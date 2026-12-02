// Parts for modulation, delay and other pedal types: OTA (CA3080), LED/LDR optocoupler, audio
// transformer, triode tube, and two delay parts (a bucket-brigade delay with its clock, and a
// PT2399-type digital echo chip).
//
// The delay parts are "functional": their pins are named by job (IN, OUT, CV/TIME, power), not by
// chip pin number, because their pinouts haven't been checked against a datasheet here. In DC and
// frequency-response runs they pass the signal straight through; in Hear it the delay itself is
// simulated (W.DELAY_PARTS, used by W.renderCircuit).
(function () {
  const W = (window.W = window.W || {});
  const num = (n) => W.spiceNum(n);
  const L = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  const T = (x, y, t, anchor = 'middle', cls = 'pin-name') => `<text x="${x}" y="${y}" class="sym-t ${cls}" text-anchor="${anchor}">${t}</text>`;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  // ---------------- OTA: CA3080 (DIP-8: 2 IN-, 3 IN+, 4 V-, 5 IABC, 6 OUT, 7 V+; 1 and 8 not connected) ----------------
  const OTA = W.chipSymbol({ label: 'OTA (CA3080)', prefix: 'U', width: 60, step: 20, title: 'CA3080',
    left: [[3, 'IN+'], [2, 'IN−'], [5, 'IABC']], right: [[7, 'V+'], [6, 'OUT'], [4, 'V−']] });
  OTA.group = 'ICs';
  OTA.props = [];
  OTA.text = () => '';
  // output current = Iabc * tanh(differential input / 2Vt); Iabc is the current into pin 5
  OTA.emit = (p, N) => {
    const n = p.name;
    return [
      `R${n}_a ${N('5')} ${n}_r 100`, `D${n}_a ${n}_r ${n}_d DOTA_${n}`, `V${n}_a ${n}_d ${N('4')} 0`, `.model DOTA_${n} D(IS=1e-14 N=1)`,
      `B${n}_o 0 ${N('6')} I = i(V${n}_a) * tanh((v(${N('3')})-v(${N('2')}))/0.052)`,
      `R${n}_out ${N('6')} ${N('4')} 15meg`, `R${n}_d ${N('3')} ${N('2')} 100k`,
      `R${n}_b1 ${N('3')} ${N('4')} 1g`, `R${n}_b2 ${N('2')} ${N('4')} 1g`,
      `B${n}_q ${N('7')} ${N('4')} I = 2*i(V${n}_a) + 10u`,
    ];
  };
  OTA.dcLinks = (p, N, link) => { for (const k of ['2', '3', '5', '6', '7']) link(N(k), N('4')); };
  // current through one of a part's internal sensing sources (readOp lists them by source name)
  const branch = (amps, part, el) => (amps || {})[`v${String(part.name).replace(/[^A-Za-z0-9_]/g, '_')}_${el}`.toLowerCase()] || 0;
  OTA.check = (part, pv, add, info, V, ctx, amps) => {
    const vs = pv('7') - pv('4'), iabc = branch(amps, part, 'a');
    info.notes.push(`Supply ${W.formatVolts(vs)}`, `Control current (IABC) ${W.formatAmps(iabc)}`);
    if (vs > 36) add('error', `${part.name} (CA3080) has ${W.formatVolts(vs)} across it; its maximum is 36 V.`, [part.id]);
    if (iabc > 2e-3) add('error', `${part.name} (CA3080) gets ${W.formatAmps(iabc)} into pin 5 (IABC); its maximum is 2 mA. Feed pin 5 through a resistor (tens of kilohms).`, [part.id]);
    else add('info', `${part.name} is an OTA: its gain is set by the current into pin 5 (IABC), now ${W.formatAmps(iabc)}. Keep it under about 1 mA with a resistor.`, [part.id]);
  };

  // ---------------- optocoupler: LED + light-dependent resistor ----------------
  const OPTO = {
    label: 'Optocoupler (LED + LDR)', prefix: 'OC', group: 'ICs',
    pins: [{ n: 'a', label: '+', x: -30, y: -20 }, { n: 'k', label: '−', x: -30, y: 20 }, { n: 'r1', x: 30, y: -20 }, { n: 'r2', x: 30, y: 20 }],
    box: [-30, -24, 30, 24],
    props: [{ k: 'speed', label: 'Light response', type: 'select', options: ['Slow (tremolo, compressor)', 'Fast'], def: 'Slow (tremolo, compressor)' }],
    text: () => '',
    draw: () => `<rect x="-22" y="-24" width="44" height="48" rx="3" class="body" stroke-dasharray="3 2"/>` +
      L(-30, -20, -12, -20) + L(-12, -20, -12, -6) + `<path d="M-18 -6H-6L-12 4Z" class="fill"/>` + L(-18, 4, -6, 4) + L(-12, 4, -12, 20) + L(-30, 20, -12, 20) +
      `<path d="M-3 -4l7 -3M-3 4l7 -3" /><path d="M4 -7l-2.5 -.3l1.2 2.2zM4 1l-2.5 -.3l1.2 2.2z" class="fill"/>` +
      L(30, -20, 12, -20) + L(12, -20, 12, -9) + `<rect x="8" y="-9" width="8" height="18" class="body"/>` + L(12, 9, 12, 20) + L(30, 20, 12, 20),
    emit: (p, N) => {
      const n = p.name, slow = !/^Fast/.test(p.props.speed);
      const up = slow ? '5k' : '1k', dn = slow ? '60k' : '8k';
      return [
        `D${n} ${N('a')} ${n}_m DOPTO_${n}`, `.model DOPTO_${n} D(IS=1e-17 RS=5 N=2 CJO=20p)`, `V${n}_s ${n}_m ${N('k')} 0`,
        // light level (1 V per mA of LED current): brightens quickly, fades slowly, like a real LDR
        `B${n}_t ${n}_t 0 V = max(i(V${n}_s), 0) * 1000`,
        `B${n}_c 0 ${n}_l I = (v(${n}_t)-v(${n}_l)) / (v(${n}_t) > v(${n}_l) ? ${up} : ${dn})`, `C${n}_l ${n}_l 0 1u`, `R${n}_l ${n}_l 0 1g`,
        // LDR: about 8 kohm at 1 mA, 1 kohm at 10 mA, 10 Mohm dark
        `B${n}_r ${N('r1')} ${N('r2')} I = v(${N('r1')},${N('r2')}) * (1e-7 + 1.26e-4 * pow(max(v(${n}_l), 1e-6), 0.9))`,
      ];
    },
    dcLinks: (p, N, link) => { link(N('a'), N('k')); link(N('r1'), N('r2')); },
    check: (part, pv, add, info, V, ctx, amps) => {
      const i = branch(amps, part, 's');
      info.notes.push(`LED current ${W.formatAmps(i)}`);
      if (i > 0.025) add('warn', `${part.name}'s LED gets ${W.formatAmps(i)}; most LEDs are rated about 20 mA. Add or increase its series resistor.`, [part.id]);
    },
  };

  // ---------------- audio transformer ----------------
  const XFMR = {
    label: 'Transformer', prefix: 'T', group: 'Passive',
    pins: [{ n: 'p1', x: -30, y: -20 }, { n: 'p2', x: -30, y: 20 }, { n: 's1', x: 30, y: -20 }, { n: 's2', x: 30, y: 20 }],
    box: [-30, -22, 30, 22],
    props: [
      { k: 'value', label: 'Primary inductance', type: 'value', def: '2', unit: 'H' },
      { k: 'ratio', label: 'Turns ratio (secondary ÷ primary)', type: 'value', def: '1', unit: '' },
    ],
    text: (p) => `1:${p.props.ratio}`,
    draw: () => {
      const coil = (x, dir) => { let d = `M${x} -20`; for (let i = 0; i < 4; i++) d += `a5 5 0 0 ${dir > 0 ? 1 : 0} 0 10`; return `<path d="${d}" fill="none"/>`; };
      return L(-30, -20, -10, -20) + L(-30, 20, -10, 20) + coil(-10, 1) + L(-2, -20, -2, 20) + L(2, -20, 2, 20) + coil(10, -1) + L(10, -20, 30, -20) + L(10, 20, 30, 20);
    },
    emit: (p, N, ctx) => {
      const n = p.name, lp = W.parseValue(p.props.value), r = W.parseValue(p.props.ratio);
      if (!(lp > 0) || !(r > 0)) { ctx.problem(p, `${p.name}: give it a primary inductance (like 2) and a turns ratio (like 1 or 0.5).`); return []; }
      const ic = (k) => { const v = ctx.opts && ctx.opts.lIc && ctx.opts.lIc[k.toLowerCase()]; return v != null ? ` IC=${num(v)}` : ''; };
      return [`L${n}_p ${N('p1')} ${n}_wp ${num(lp)}${ic(`L${n}_p`)}`, `R${n}_dp ${n}_wp ${N('p2')} 1`, `L${n}_s ${N('s1')} ${n}_ws ${num(lp * r * r)}${ic(`L${n}_s`)}`, `R${n}_ds ${n}_ws ${N('s2')} 1`, `K${n} L${n}_p L${n}_s 0.99`,
        `R${n}_w1 ${N('p1')} ${N('p2')} 1meg`, `R${n}_w2 ${N('s1')} ${N('s2')} 1meg`];
    },
    dcLinks: (p, N, link) => { link(N('p1'), N('p2')); link(N('s1'), N('s2')); },
  };

  // ---------------- triode (one half of a 12AX7-family tube; Koren model) ----------------
  const TUBES = {
    '12AX7': { mu: 100, ex: 1.4, kg1: 1060, kp: 600, kvb: 300 },
    '12AT7': { mu: 60, ex: 1.35, kg1: 460, kp: 300, kvb: 300 },
    '12AU7': { mu: 21.5, ex: 1.3, kg1: 1180, kp: 84, kvb: 300 },
  };
  W.TUBES = TUBES;
  const TRIODE = {
    label: 'Tube (triode)', prefix: 'V', group: 'Semiconductors',
    pins: [{ n: 'p', label: 'plate', x: 0, y: -30 }, { n: 'g', label: 'grid', x: -30, y: 0 }, { n: 'k', label: 'cathode', x: 0, y: 30 }],
    box: [-30, -30, 18, 30],
    props: [{ k: 'model', label: 'Tube', type: 'select', options: Object.keys(TUBES), def: '12AX7' }],
    text: (p) => p.props.model,
    draw: () => `<circle cx="0" cy="0" r="17" class="body"/>` + L(0, -30, 0, -9) + L(-8, -9, 8, -9) + `<path d="M-10 0h3m2 0h3m2 0h3m2 0h3"/>` + L(-30, 0, -10, 0) +
      `<path d="M-8 11v-3h16v3"/>` + L(0, 11, 0, 30),
    emit: (p, N) => {
      const n = p.name, m = TUBES[p.props.model] || TUBES['12AX7'];
      return [
        `B${n}_e ${n}_e 0 V = (max(v(${N('p')},${N('k')}),0)/${m.kp}) * ln(1 + exp(min(${m.kp}*(1/${m.mu} + v(${N('g')},${N('k')})/sqrt(${m.kvb} + v(${N('p')},${N('k')})*v(${N('p')},${N('k')}))), 50)))`,
        `B${n}_i ${N('p')} ${N('k')} I = 2 * pow(max(v(${n}_e), 0), ${m.ex}) / ${m.kg1}`,
        `D${n}_g ${N('g')} ${n}_gd DGRID_${n}`, `R${n}_g ${n}_gd ${N('k')} 2k`, `.model DGRID_${n} D(IS=1e-8 N=1.5)`,
        `C${n}_gk ${N('g')} ${N('k')} 1.6p`, `C${n}_gp ${N('g')} ${N('p')} 1.7p`, `C${n}_pk ${N('p')} ${N('k')} 0.46p`,
        `R${n}_pk ${N('p')} ${N('k')} 100meg`,
      ];
    },
    dcLinks: (p, N, link) => { link(N('p'), N('k')); }, // the grid needs its own resistor (grid leak)
    check: (part, pv, add, info) => {
      const vpk = pv('p') - pv('k'), vgk = pv('g') - pv('k');
      info.notes.push(`Plate to cathode ${W.formatVolts(vpk)}`, `Grid to cathode ${W.formatVolts(vgk)}`);
      if (vgk > 0.2) add('warn', `${part.name}'s grid is above its cathode (${W.formatVolts(vgk)}), so it draws grid current and distorts. Usually the cathode sits a volt or two above the grid (a cathode resistor does this).`, [part.id]);
      add('info', `${part.name} is a tube: it also needs its heater powered (12.6 V across pins 4 and 5, or 6.3 V with 4+5 joined against pin 9). The heater isn't drawn or simulated.`, [part.id]);
    },
  };

  // ---------------- delay parts ----------------
  const box5 = (title, cvName) => ({
    pins: [{ n: 'in', label: 'IN', x: -40, y: -10 }, { n: cvName, label: cvName.toUpperCase(), x: -40, y: 10 }, { n: 'out', label: 'OUT', x: 40, y: 0 },
      { n: 'vdd', label: 'V+', x: 0, y: -30 }, { n: 'gnd', label: 'GND', x: 0, y: 30 }],
    box: [-40, -30, 40, 30],
    draw: () => `<rect x="-30" y="-20" width="60" height="40" class="body"/>` + L(-40, -10, -30, -10) + L(-40, 10, -30, 10) + L(30, 0, 40, 0) + L(0, -30, 0, -20) + L(0, 20, 0, 30) +
      T(-27, -7.5, 'IN', 'start') + T(-27, 12.5, cvName.toUpperCase(), 'start') + T(27, 2.5, 'OUT', 'end') + T(0, -12, 'V+') + T(0, 17, 'GND') + T(0, 4, title, 'middle', 'pin-name chip-title'),
  });
  const BBD = {
    label: 'Delay chip (BBD, for chorus / flanger)', prefix: 'U', group: 'ICs', ...box5('BBD', 'cv'),
    props: [
      { k: 'stages', label: 'Stages', type: 'select', options: ['512', '1024', '2048', '4096'], def: '1024' },
      { k: 'fmin', label: 'Slowest clock (CV at 0 V)', type: 'value', def: '40k', unit: 'Hz' },
      { k: 'fmax', label: 'Fastest clock (CV at V+)', type: 'value', def: '200k', unit: 'Hz' },
    ],
    text: (p) => `${p.props.stages} stages`,
    emit: (p, N, ctx) => {
      const n = p.name, d = ctx.opts && ctx.opts.delayOut && ctx.opts.delayOut[p.id];
      const out = d ? [`V${n}_o ${n}_o 0 PWL(${d})`] : [`B${n}_o ${n}_o 0 V = v(${N('in')})`];
      return [...out, `R${n}_o ${n}_o ${N('out')} 100`, `R${n}_i ${N('in')} ${N('gnd')} 1meg`, `R${n}_c ${N('cv')} ${N('gnd')} 1meg`, `I${n}_q ${N('vdd')} ${N('gnd')} 4m`];
    },
    dcLinks: (p, N, link) => { for (const k of ['in', 'cv', 'out', 'vdd']) link(N(k), N('gnd')); },
    check: (part, pv, add, info) => {
      const vdd = pv('vdd') - pv('gnd'), d = W.DELAY_PARTS.bbd.tau(part, pv('cv') - pv('gnd'), vdd);
      info.notes.push(`Supply ${W.formatVolts(vdd)}`, `Delay now ${(d * 1000).toFixed(2)} ms`);
      if (vdd < 4.5 || vdd > 15) add('warn', `${part.name} (BBD) is getting ${W.formatVolts(vdd)}; low-voltage BBDs run on about 5 to 10 V.`, [part.id]);
      add('info', `${part.name} is a bucket-brigade delay with its clock. Wiring it for real: follow your BBD and clock chip's datasheet (e.g. MN3207 + MN3102); the CV pin here is the clock's control voltage. The delay is heard in Hear it; graphs show it as a straight wire.`, [part.id]);
    },
  };
  const ECHO = {
    label: 'Echo chip (PT2399 type)', prefix: 'U', group: 'ICs', ...box5('ECHO', 'time'),
    props: [],
    text: () => 'PT2399 type',
    emit: (p, N, ctx) => {
      const n = p.name, d = ctx.opts && ctx.opts.delayOut && ctx.opts.delayOut[p.id];
      return [
        `B${n}_m ${n}_m 0 V = (v(${N('vdd')})+v(${N('gnd')}))/2`, `R${n}_i ${N('in')} ${n}_m 50k`,
        ...(d ? [`V${n}_o ${n}_o 0 PWL(${d})`] : [`B${n}_o ${n}_o 0 V = v(${N('in')})`]), `R${n}_o ${n}_o ${N('out')} 100`,
        // TIME: the chip feeds 100 uA out of this pin; your resistor to ground sets the delay
        `I${n}_t ${N('vdd')} ${N('time')} 100u`, `D${n}_t ${N('time')} ${N('vdd')} DECHO_${n}`, `.model DECHO_${n} D(IS=1e-14 N=1)`,
        `I${n}_q ${N('vdd')} ${N('gnd')} 15m`,
      ];
    },
    dcLinks: (p, N, link) => { for (const k of ['in', 'time', 'out', 'vdd']) link(N(k), N('gnd')); },
    check: (part, pv, add, info) => {
      const vdd = pv('vdd') - pv('gnd'), vt = pv('time') - pv('gnd');
      info.notes.push(`Supply ${W.formatVolts(vdd)}`, `Delay about ${Math.round(W.DELAY_PARTS.echo.tau(part, vt, vdd) * 1000)} ms`);
      if (vdd > 5.5) add('error', `${part.name} (echo chip) is getting ${W.formatVolts(vdd)}. It runs on 5 V: feed it from a 78L05 regulator.`, [part.id]);
      else if (vdd < 4.5) add('warn', `${part.name} (echo chip) supply is only ${W.formatVolts(vdd)}; it needs 5 V.`, [part.id]);
      if (vt > vdd + 0.3) add('warn', `${part.name}: nothing is connected from TIME to ground, so the delay is at its longest and the sound will be very lo-fi. Use a resistor or pot (up to about 27k) to ground.`, [part.id]);
      add('info', `${part.name} is a PT2399-type digital echo chip. Wiring it for real: follow the PT2399 datasheet application circuit; TIME is its delay pin (a resistor to ground; longer delay with more resistance, about 30 to 340 ms). The echo is heard in Hear it; graphs show it as a straight wire.`, [part.id]);
    },
  };

  // How the delay parts behave in time (used by audio rendering). v* are pin voltages relative to GND.
  W.DELAY_PARTS = {
    bbd: {
      tau: (p, vcv, vdd) => {
        const st = +p.props.stages || 1024, f0 = W.parseValue(p.props.fmin) || 40e3, f1 = Math.max(f0, W.parseValue(p.props.fmax) || 200e3);
        const f = f0 * Math.pow(f1 / f0, clamp(vdd > 0 ? vcv / vdd : 0, 0, 1));
        return st / (2 * f);
      },
      minTau: (p) => (+p.props.stages || 1024) / (2 * Math.max(W.parseValue(p.props.fmin) || 40e3, W.parseValue(p.props.fmax) || 200e3)),
      // bandwidth of the bucket brigade: about a third of the clock
      cutoff: (p, tau) => Math.min(18000, (+p.props.stages || 1024) / (2 * tau) / 3),
      shape: null,
    },
    echo: {
      tau: (p, vt) => (30 + 112 * clamp(vt, 0, 2.77)) / 1000, // approximate: 30 ms to about 340 ms
      minTau: () => 0.03,
      cutoff: (p, tau) => 9000 * Math.sqrt(0.03 / tau), // longer delays are darker
      shape: (x) => 1.5 * Math.tanh(x / 1.5), // gentle limiting around the chip's mid-supply
    },
  };

  Object.assign(W.PARTS, { ota: OTA, opto: OPTO, xfmr: XFMR, triode: TRIODE, bbd: BBD, echo: ECHO });
})();
