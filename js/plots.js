// Frequency-response and waveform plots, drawn on <canvas>.
(function () {
  const W = (window.W = window.W || {});
  const SNAP_COLORS = ['#b07cff', '#ff7ab6', '#5fd4d4', '#c9d65a', '#ff9b5a'];

  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

  function setup(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    return { g, w, h };
  }

  function message(canvas, text) {
    const { g, w, h } = setup(canvas);
    g.fillStyle = css('--muted');
    g.font = '12px system-ui, sans-serif';
    g.textAlign = 'center';
    wrapText(g, text, w / 2, h / 2 - 8, w - 40, 16);
  }
  function wrapText(g, text, x, y, maxW, lh) {
    const words = text.split(' ');
    let line = '', lines = [];
    for (const wd of words) { const t = line ? line + ' ' + wd : wd; if (g.measureText(t).width > maxW && line) { lines.push(line); line = wd; } else line = t; }
    lines.push(line);
    lines.forEach((l, i) => g.fillText(l, x, y + (i - (lines.length - 1) / 2) * lh));
  }

  const fmtF = (f) => (f >= 1000 ? (f / 1000).toFixed(f >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k' : Math.round(f) + '');

  // ---------- frequency response ----------
  // data: {f:[], db:[]}, snaps:[{f,db,label}], opts:{scale:'auto'|20|40|80, center0:bool}, hoverX
  W.drawFreq = function (canvas, data, snaps, opts, hoverX) {
    if (!data) return message(canvas, opts.msg || 'Press Run to see the frequency response.');
    const { g, w, h } = setup(canvas);
    const L = 40, R = 10, T = 10, B = 22;
    const fx = (f) => L + ((Math.log10(f) - 1) / (Math.log10(20000) - 1)) * (w - L - R);
    const all = [data, ...snaps];
    let lo, hi;
    const vals = all.flatMap((d) => d.db).filter(isFinite);
    const dmin = Math.min(...vals), dmax = Math.max(...vals);
    if (opts.scale === 'auto') {
      lo = Math.floor((dmin - 3) / 5) * 5; hi = Math.ceil((dmax + 3) / 5) * 5;
      if (hi - lo < 12) { const m = (hi + lo) / 2; lo = m - 6; hi = m + 6; }
    } else {
      const span = +opts.scale;
      const mid = opts.center0 ? 0 : Math.round(((dmin + dmax) / 2) / 5) * 5;
      lo = mid - span / 2; hi = mid + span / 2;
    }
    if (opts.center0 && opts.scale === 'auto') { const m = Math.max(Math.abs(lo), Math.abs(hi)); lo = -m; hi = m; }
    const fy = (db) => T + (1 - (db - lo) / (hi - lo)) * (h - T - B);

    // grid
    g.strokeStyle = css('--line'); g.lineWidth = 1; g.fillStyle = css('--muted'); g.font = '10px system-ui, sans-serif';
    g.textAlign = 'center';
    for (const f of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) {
      const x = Math.round(fx(f)) + 0.5;
      g.beginPath(); g.moveTo(x, T); g.lineTo(x, h - B); g.stroke();
      g.fillText(fmtF(f), x, h - 7);
    }
    const step = (hi - lo) > 60 ? 20 : (hi - lo) > 30 ? 10 : 5;
    g.textAlign = 'right';
    for (let d = Math.ceil(lo / step) * step; d <= hi; d += step) {
      const y = Math.round(fy(d)) + 0.5;
      g.strokeStyle = d === 0 ? css('--muted') : css('--line');
      g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke();
      g.fillText(d + ' dB', L - 4, y + 3);
    }
    // curves
    const line = (d, color, dash) => {
      g.save();
      g.beginPath(); g.rect(L, T, w - L - R, h - T - B); g.clip();
      g.strokeStyle = color; g.lineWidth = 2; g.setLineDash(dash || []);
      g.beginPath();
      d.f.forEach((f, i) => { const x = fx(f), y = fy(d.db[i]); i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.stroke(); g.restore();
    };
    snaps.forEach((s, i) => line(s, SNAP_COLORS[i % SNAP_COLORS.length], [5, 3]));
    line(data, css('--accent'));
    // legend for snapshots
    g.textAlign = 'left'; g.font = '10px system-ui, sans-serif';
    snaps.forEach((s, i) => { g.fillStyle = SNAP_COLORS[i % SNAP_COLORS.length]; g.fillText('– – ' + s.label, L + 6, T + 12 + i * 12); });
    // hover readout
    if (hoverX != null && hoverX >= L && hoverX <= w - R) {
      const f = Math.pow(10, 1 + ((hoverX - L) / (w - L - R)) * (Math.log10(20000) - 1));
      let i = data.f.findIndex((x) => x >= f); if (i < 0) i = data.f.length - 1;
      const x = fx(data.f[i]), y = fy(data.db[i]);
      g.strokeStyle = css('--muted'); g.setLineDash([2, 2]); g.beginPath(); g.moveTo(x, T); g.lineTo(x, h - B); g.stroke(); g.setLineDash([]);
      g.fillStyle = css('--accent'); g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fill();
      const t = `${fmtF(data.f[i])}Hz  ${data.db[i].toFixed(1)} dB`;
      g.font = '11px system-ui, sans-serif';
      const tw = g.measureText(t).width + 10;
      const bx = Math.min(w - R - tw, x + 8);
      g.fillStyle = css('--panel'); g.fillRect(bx, T + 2, tw, 17);
      g.fillStyle = css('--ink'); g.textAlign = 'left'; g.fillText(t, bx + 5, T + 14);
    }
  };

  // ---------- waveform ----------
  // data: {t:[], out:[], inp:[]} (seconds, volts)
  W.drawWave = function (canvas, data, snaps, opts) {
    if (!data) return message(canvas, opts.msg || 'Press Run to see the waveform.');
    const { g, w, h } = setup(canvas);
    const L = 44, R = 10, T = 10, B = 22;
    const series = [{ v: data.out, c: css('--accent') }];
    if (opts.showInput) series.push({ v: data.inp, c: css('--wire'), dash: [4, 3] });
    snaps.forEach((s, i) => series.push({ v: s.out, t: s.t, c: SNAP_COLORS[i % SNAP_COLORS.length], dash: [5, 3], label: s.label }));
    const vals = series.flatMap((s) => s.v);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = Math.max((hi - lo) * 0.08, 0.01);
    lo -= pad; hi += pad;
    const t0 = data.t[0], t1 = data.t[data.t.length - 1];
    const tx = (t, base) => L + ((t - base) / (t1 - t0)) * (w - L - R);
    const vy = (v) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
    g.strokeStyle = css('--line'); g.lineWidth = 1; g.fillStyle = css('--muted'); g.font = '10px system-ui, sans-serif';
    // volts grid
    const nice = (r) => { const p = Math.pow(10, Math.floor(Math.log10(r))); const m = r / p; return (m < 2 ? 1 : m < 5 ? 2 : 5) * p; };
    const vs = nice((hi - lo) / 5);
    g.textAlign = 'right';
    for (let v = Math.ceil(lo / vs) * vs; v <= hi; v += vs) {
      const y = Math.round(vy(v)) + 0.5;
      g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke();
      g.fillText(W.formatVolts(Math.abs(v) < vs / 1000 ? 0 : v).replace(' ', ''), L - 4, y + 3);
    }
    // time grid (ms)
    const ts = nice((t1 - t0) / 6);
    g.textAlign = 'center';
    for (let t = 0; t <= t1 - t0 + 1e-12; t += ts) {
      const x = Math.round(tx(t0 + t, t0)) + 0.5;
      g.beginPath(); g.moveTo(x, T); g.lineTo(x, h - B); g.stroke();
      g.fillText((t * 1000).toFixed(ts < 1e-3 ? 1 : 0) + ' ms', x, h - 7);
    }
    g.save(); g.beginPath(); g.rect(L, T, w - L - R, h - T - B); g.clip();
    for (const s of series.slice().reverse()) {
      const ts2 = s.t || data.t;
      g.strokeStyle = s.c; g.lineWidth = 2; g.setLineDash(s.dash || []);
      g.beginPath();
      s.v.forEach((v, i) => { const x = tx(ts2[i], ts2[0]), y = vy(v); i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.stroke();
    }
    g.restore();
    g.setLineDash([]); g.textAlign = 'left'; g.font = '10px system-ui, sans-serif';
    let ly = T + 12;
    if (opts.showInput) { g.fillStyle = css('--wire'); g.fillText('– – input', L + 6, ly); ly += 12; }
    snaps.forEach((s, i) => { g.fillStyle = SNAP_COLORS[i % SNAP_COLORS.length]; g.fillText('– – ' + s.label, L + 6, ly); ly += 12; });
  };

  W.SNAP_COLORS = SNAP_COLORS;
})();
