// Chips and parts used around them: FV-1 DSP, 24LC32A EEPROM, 3-pin regulator,
// crystal, on/off switch. FV-1 pins and support values are from the Spin
// Semiconductor FV-1 datasheet (SPN1001-DS-170829). The FV-1 is digital inside,
// so the simulator treats it as a black box: correct pins, loads and DC levels,
// and the dry signal passed straight through (no reverb).
(function () {
  const W = (window.W = window.W || {});
  const num = (n) => W.spiceNum(n);
  const L = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  const sname = (s) => String(s).replace(/[^A-Za-z0-9_]/g, '_');

  // Rectangular chip symbol: left pins top-down, right pins top-down.
  // pin: [number, name, optional]
  function chip({ label, prefix, left, right, step = 10, width = 80, title }) {
    const rows = Math.max(left.length, right.length);
    const top = -Math.floor((rows - 1) / 2) * step;
    const pins = [];
    left.forEach(([n, name, opt], i) => pins.push({ n: String(n), label: name, x: -width / 2 - 10, y: top + i * step, side: 'l', optional: !!opt }));
    right.forEach(([n, name, opt], i) => pins.push({ n: String(n), label: name, x: width / 2 + 10, y: top + i * step, side: 'r', optional: !!opt }));
    const y1 = top - step / 2 - 4, y2 = top + (rows - 1) * step + step / 2 + 4;
    const draw = () => {
      let s = `<rect x="${-width / 2}" y="${y1}" width="${width}" height="${y2 - y1}" class="body"/>`;
      for (const p of pins) {
        const ex = p.side === 'l' ? -width / 2 : width / 2;
        s += L(p.x, p.y, ex, p.y);
        s += `<text x="${p.side === 'l' ? ex + 3 : ex - 3}" y="${p.y + 2.2}" class="sym-t pin-name"${p.side === 'r' ? ' text-anchor="end"' : ''}>${W.esc(p.label)}</text>`;
        s += `<text x="${p.side === 'l' ? p.x + 1 : p.x - 1}" y="${p.y - 1.5}" class="sym-t pin-num"${p.side === 'r' ? ' text-anchor="end"' : ''}>${p.n}</text>`;
      }
      if (title) s += `<text x="0" y="${y2 - 4}" class="sym-t pin-name" text-anchor="middle">${W.esc(title)}</text>`;
      return s;
    };
    return { label, prefix, pins, box: [-width / 2 - 10, y1, width / 2 + 10, y2], draw, chip: true };
  }

  // ---------------- FV-1 ----------------
  const FV1 = chip({
    label: 'FV-1 DSP chip', prefix: 'U', width: 100, step: 20, title: 'FV-1',
    left: [[1, 'LIN'], [2, 'RIN'], [3, 'MID'], [4, 'GND'], [5, 'CLIP', true], [6, 'AVDD'], [7, 'GND'], [8, 'DVDD'], [9, 'X2'], [10, 'X1'], [11, 'GND'], [12, 'T1'], [13, 'T0'], [14, 'SCK', true]],
    right: [[28, 'LOUT'], [27, 'ROUT', true], [26, 'REFP'], [25, 'REFN'], [24, 'GND'], [23, 'DVDD'], [22, 'POT2', true], [21, 'POT1', true], [20, 'POT0', true], [19, 'GND'], [18, 'S2'], [17, 'S1'], [16, 'S0'], [15, 'SDA', true]],
  });
  // ROM programs (datasheet table 1)
  const FV1_ROM = [
    ['Chorus-reverb', 'Reverb mix', 'Chorus rate', 'Chorus mix'],
    ['Flange-reverb', 'Reverb mix', 'Flange rate', 'Flange mix'],
    ['Tremolo-reverb', 'Reverb mix', 'Tremolo rate', 'Tremolo mix'],
    ['Pitch shift', 'Pitch ±4 semitones', '—', '—'],
    ['Pitch-echo', 'Pitch shift', 'Echo delay', 'Echo mix'],
    ['Test', '—', '—', '—'],
    ['Reverb 1', 'Reverb time', 'HF filter', 'LF filter'],
    ['Reverb 2', 'Reverb time', 'HF filter', 'LF filter'],
  ];
  W.FV1_ROM = FV1_ROM;
  const FV1_SUB = `.subckt WFV1 p1 p2 p3 p4 p5 p6 p7 p8 p9 p10 p11 p12 p13 p14 p15 p16 p17 p18 p19 p20 p21 p22 p23 p24 p25 p26 p27 p28
* ground pins are joined inside the chip
Rg1 p4 p7 0.1
Rg2 p7 p11 0.1
Rg3 p11 p19 0.1
Rg4 p19 p24 0.1
* supply current, about 55 mA typical in total
Ia p6 p4 15m
Id1 p8 p7 20m
Id2 p23 p24 20m
* MID reference and input bias at half the analog supply
Bm m 0 V = (v(p6)+v(p4))/2
Rmid m p3 1k
Ril p1 m 100k
Rir p2 m 100k
* outputs: dry signal passed straight through (the DSP effect is not simulated)
Bl ol 0 V = v(m) + (v(p1)-v(m))
Rol ol p28 100
Br or 0 V = v(m) + (v(p2)-v(m))
Ror or p27 100
* pot inputs about 10 Mohm
Rp0 p20 p4 10meg
Rp1 p21 p4 10meg
Rp2 p22 p4 10meg
* crystal oscillator: internal 10 Mohm bias and 12 pF to ground on each pin
Rx p10 p9 10meg
Cx1 p10 p4 12p
Cx2 p9 p4 12p
* EEPROM lines have internal 3.75 kohm pull-ups
Rsck p14 p8 3.75k
Rsda p15 p8 3.75k
* logic inputs and the clip output are high impedance
Rt0 p13 p4 10meg
Rt1 p12 p4 10meg
Rs0 p16 p4 10meg
Rs1 p17 p4 10meg
Rs2 p18 p4 10meg
Rclip p5 p6 10meg
* reference input draws about 30 uA
Iref p26 p25 30u
.ends`;
  FV1.group = 'ICs';
  FV1.props = [];
  FV1.text = () => '';
  FV1.emit = (p, N, ctx) => {
    ctx.models.WFV1 = FV1_SUB;
    ctx.notes = ctx.notes || {};
    ctx.notes.fv1 = true;
    return [`X${p.name} ${Array.from({ length: 28 }, (_, i) => N(String(i + 1))).join(' ')} WFV1`];
  };
  FV1.dcLinks = (p, N, link) => { for (let i = 1; i <= 28; i++) if (i !== 4) link(N(String(i)), N('4')); };
  FV1.check = (part, pv, add, info) => {
    const avdd = pv('6') - pv('4'), dvdd = pv('8') - pv('4'), dvdd2 = pv('23') - pv('24');
    info.notes.push(`Analog supply ${W.formatVolts(avdd)}`, `Digital supply ${W.formatVolts(dvdd)}`);
    const vmax = Math.max(avdd, dvdd, dvdd2);
    if (vmax > 3.5) add('error', `${part.name} (FV-1) is getting ${W.formatVolts(vmax)}. Its absolute maximum is 3.5 V: it runs on 3.3 V, so feed it from a 3.3 V regulator.`, [part.id]);
    else if (Math.min(avdd, dvdd, dvdd2) < 3.0) add('warn', `${part.name} (FV-1) supply is only ${W.formatVolts(Math.min(avdd, dvdd, dvdd2))} on at least one power pin. It needs 3.3 V on AVDD (pin 6) and both DVDD pins (8 and 23).`, [part.id]);
    if (pv('12') - pv('4') > 0.5) add('warn', `${part.name} (FV-1) pin 12 (T1) must be tied to ground for normal operation.`, [part.id]);
    const hi = (pin) => pv(pin) - pv('4') > dvdd / 2;
    const prog = (hi('16') ? 1 : 0) + (hi('17') ? 2 : 0) + (hi('18') ? 4 : 0);
    const ext = hi('13');
    const rom = FV1_ROM[prog];
    info.notes.push(ext ? `Program ${prog} from the external EEPROM` : `Program ${prog}: ${rom[0]}`);
    if (!ext) info.notes.push(`Pot 0 ${rom[1]}`, `Pot 1 ${rom[2]}`, `Pot 2 ${rom[3]}`);
    add('info', `${part.name} is an FV-1 digital effects chip. Wamplame simulates everything around it, but passes the signal straight through the chip, so you won't hear its ${ext ? 'EEPROM program' : rom[0].toLowerCase()} effect.`, [part.id]);
  };

  // ---------------- 24LC32A EEPROM ----------------
  const EE = chip({
    label: 'EEPROM (24LC32A)', prefix: 'U', step: 20, width: 60, title: '24LC32A',
    left: [[1, 'A0'], [2, 'A1'], [3, 'A2'], [4, 'VSS']],
    right: [[8, 'VCC'], [7, 'WP'], [6, 'SCL'], [5, 'SDA']],
  });
  EE.group = 'ICs';
  EE.props = [];
  EE.text = () => '';
  EE.emit = (p, N) => {
    const n = sname(p.name);
    return [`I${n}_q ${N('8')} ${N('4')} 1u`, ...['1', '2', '3', '5', '6', '7'].map((k) => `R${n}_${k} ${N(k)} ${N('4')} 10meg`)];
  };
  EE.dcLinks = (p, N, link) => { for (const k of ['1', '2', '3', '5', '6', '7', '8']) link(N(k), N('4')); };

  // ---------------- regulator ----------------
  const REG = {
    label: 'Voltage regulator', prefix: 'U', group: 'ICs',
    pins: [{ n: 'in', label: 'IN', x: -30, y: 0 }, { n: 'gnd', label: 'GND', x: 0, y: 20 }, { n: 'out', label: 'OUT', x: 30, y: 0 }],
    box: [-30, -12, 30, 20],
    props: [{ k: 'model', label: 'Part', type: 'select', options: ['78L33 (3.3 V)', '78L05 (5 V)', 'LM1117-3.3 (3.3 V)'], def: '78L33 (3.3 V)' }],
    text: (p) => p.props.model.replace(/ \(.*\)/, ''),
    draw: () => `<rect x="-20" y="-10" width="40" height="20" class="body"/>` + L(-30, 0, -20, 0) + L(20, 0, 30, 0) + L(0, 10, 0, 20) +
      `<text x="-17" y="2.5" class="sym-t pin-name">IN</text><text x="17" y="2.5" class="sym-t pin-name" text-anchor="end">OUT</text>`,
    emit: (p, N) => {
      const v = parseFloat((p.props.model.match(/\(([\d.]+) V\)/) || [])[1] || 3.3);
      const drop = /1117/.test(p.props.model) ? 1.1 : 1.7;
      const n = sname(p.name);
      // output current is drawn from the input (F source mirrors the sensed load current)
      return [`B${n} ${n}_o 0 V = v(${N('gnd')}) + max(0, min(${v}, v(${N('in')})-v(${N('gnd')})-${drop}))`, `R${n}_o ${n}_o ${n}_s 0.3`,
        `V${n}_s ${n}_s ${N('out')} 0`, `F${n} ${N('in')} ${N('gnd')} V${n}_s 1`, `I${n}_q ${N('in')} ${N('gnd')} 3m`];
    },
    dcLinks: (p, N, link) => { link(N('in'), N('gnd')); link(N('out'), N('gnd')); },
    check: (part, pv, add, info) => {
      const vin = pv('in') - pv('gnd'), vout = pv('out') - pv('gnd');
      info.notes.push(`Input ${W.formatVolts(vin)}`, `Output ${W.formatVolts(vout)}`);
      const want = parseFloat((part.props.model.match(/\(([\d.]+) V\)/) || [])[1] || 3.3);
      if (vout < want - 0.15) add('warn', `${part.name} is only putting out ${W.formatVolts(vout)} instead of ${want} V. Its input (${W.formatVolts(vin)}) is too low, or the load draws too much.`, [part.id]);
    },
  };

  // ---------------- crystal ----------------
  const XTAL = {
    label: 'Crystal', prefix: 'Y', group: 'Passive',
    pins: [{ n: '1', x: -20, y: 0 }, { n: '2', x: 20, y: 0 }],
    box: [-20, -10, 20, 10],
    props: [{ k: 'value', label: 'Frequency', type: 'value', def: '32.768k', unit: 'Hz' }],
    text: (p) => p.props.value + 'Hz',
    draw: () => L(-20, 0, -7, 0) + L(-7, -8, -7, 8) + `<rect x="-4" y="-9" width="8" height="18" class="body"/>` + L(7, -8, 7, 8) + L(7, 0, 20, 0),
    emit: (p, N) => [`C${sname(p.name)} ${N('1')} ${N('2')} 2p`],
  };

  // ---------------- on/off switch ----------------
  const SPST = {
    label: 'Switch (on/off)', prefix: 'SW', group: 'Switches', knob: true,
    pins: [{ n: '1', x: -20, y: 0 }, { n: '2', x: 20, y: 0 }],
    box: [-20, -12, 20, 6],
    props: [
      { k: 'pos', label: 'Position', type: 'select', options: ['Closed', 'Open'], def: 'Closed' },
      { k: 'knobName', label: 'Switch label', type: 'text', def: '' },
    ],
    text: () => '',
    draw: (p) => L(-20, 0, -10, 0) + `<circle cx="-8" cy="0" r="2" class="fill"/><circle cx="10" cy="0" r="2" class="fill"/>` + L(12, 0, 20, 0) +
      (p.props.pos === 'Open' ? L(-8, 0, 9, -10) : L(-8, 0, 9, -3)),
    emit: (p, N) => (p.props.pos === 'Open' ? [] : [`R${sname(p.name)} ${N('1')} ${N('2')} 0.01`]),
    dcLinks: (p, N, link) => { if (p.props.pos !== 'Open') link(N('1'), N('2')); },
  };

  W.chipSymbol = chip;
  Object.assign(W.PARTS, { fv1: FV1, eeprom: EE, reg: REG, crystal: XTAL, spst: SPST });
})();
