// Neural Amp Modeler (.nam) player for WaveNet models, written from the
// open-source NAM format. Runs sample by sample with ring buffers.
//
// Supported: the standard WaveNet layout (legacy "head_size"/"head_bias"/"gated"
// keys) and the newer per-array "head" object, per-layer kernel sizes and
// activations, gating, bottleneck, and layer1x1 on/off. Not supported (clear
// error instead): FiLM, grouped convolutions, head1x1, a post-head, condition DSP,
// and non-WaveNet architectures.
(function () {
  const W = (window.W = window.W || {});

  const ACT = {
    tanh: Math.tanh,
    fasttanh: Math.tanh,
    relu: (x) => (x > 0 ? x : 0),
    sigmoid: (x) => 1 / (1 + Math.exp(-x)),
    hardtanh: (x) => (x > 1 ? 1 : x < -1 ? -1 : x),
    leakyrelu: (x) => (x > 0 ? x : 0.01 * x),
    softsign: (x) => x / (1 + Math.abs(x)),
    silu: (x) => x / (1 + Math.exp(-x)),
    softsigmoid: (x) => 0.5 * (1 + x / (1 + Math.abs(x))),
  };
  function actFn(a) {
    if (a == null) return ACT.tanh;
    if (typeof a === 'object') {
      const t = String(a.type || a.name || '').toLowerCase();
      if (t === 'leakyrelu' && a.negative_slope != null) { const s = a.negative_slope; return (x) => (x > 0 ? x : s * x); }
      if (t === 'hardtanh' && (a.min_val != null || a.max_val != null)) { const lo = a.min_val ?? -1, hi = a.max_val ?? 1; return (x) => (x > hi ? hi : x < lo ? lo : x); }
      a = t;
    }
    const f = ACT[String(a).toLowerCase()];
    if (!f) throw new Error(`activation "${a}" isn't supported yet`);
    return f;
  }
  const perLayer = (v, n) => (Array.isArray(v) ? v : Array(n).fill(v));

  W.loadNam = function (json) {
    if (typeof json === 'string') json = JSON.parse(json);
    if (json.architecture !== 'WaveNet') throw new Error(`this is a ${json.architecture || 'unknown'} model; only WaveNet models are supported so far`);
    const cfg = json.config;
    if (cfg.head) throw new Error('models with a post-head are not supported yet');
    if (cfg.condition_dsp) throw new Error('models with condition DSP are not supported yet');
    const w = json.weights;
    let p = 0;
    const take = (n) => { if (p + n > w.length) throw new Error('the weights are shorter than the layout needs'); const a = Float32Array.from(w.slice(p, p + n)); p += n; return a; };

    const arrays = cfg.layers.map((lc, ai) => {
      for (const k of ['conv_pre_film', 'conv_post_film', 'input_mixin_pre_film', 'input_mixin_post_film', 'activation_pre_film', 'activation_post_film', 'layer1x1_post_film', 'head1x1_post_film']) {
        if (lc[k] && lc[k].active) throw new Error('FiLM layers are not supported yet');
      }
      if (lc.head1x1 && lc.head1x1.active) throw new Error('head1x1 layers are not supported yet');
      if ((lc.layer1x1 && lc.layer1x1.groups > 1) || lc.groups_input > 1 || lc.groups > 1) throw new Error('grouped convolutions are not supported yet');
      const C = lc.channels, Cin = lc.input_size, Cc = lc.condition_size;
      if (Cc !== 1) throw new Error('only models conditioned on the input signal are supported');
      const B = lc.bottleneck || C;
      const dil = lc.dilations, n = dil.length;
      const ks = perLayer(lc.kernel_sizes ?? lc.kernel_size, n);
      const acts = perLayer(lc.activation, n);
      const gmodes = lc.gating_mode != null ? perLayer(lc.gating_mode, n) : perLayer(lc.gated ? 'gated' : 'none', n);
      const secs = lc.secondary_activation != null ? perLayer(lc.secondary_activation, n) : perLayer('Sigmoid', n);
      const l1x1 = lc.layer1x1 ? lc.layer1x1.active !== false : true;
      const H = lc.head ? lc.head.out_channels : lc.head_size;
      const HK = lc.head ? lc.head.kernel_size : 1;
      const HB = lc.head ? lc.head.bias : !!lc.head_bias;

      const rechannel = take(C * Cin); // [C][Cin], no bias
      const layers = dil.map((d, i) => {
        const gm = gmodes[i];
        if (gm !== 'none' && gm !== 'gated' && gm !== 'blended') throw new Error(`gating mode "${gm}" isn't supported`);
        const M = gm === 'none' ? B : 2 * B;
        const K = ks[i];
        const L = {
          d, K, M, gm,
          act: actFn(acts[i]), sec: gm === 'none' ? null : actFn(secs[i]),
          conv: take(M * C * K), convB: take(M), // [M][C][K], bias
          mix: take(M * Cc), // [M][Cc], no bias
        };
        if (l1x1) { L.w1 = take(C * B); L.b1 = take(C); } // [C][B], bias
        else if (B !== C) throw new Error('bottleneck without layer1x1 is not supported');
        // input history ring buffer
        let len = 1; while (len < (K - 1) * d + 1) len <<= 1;
        L.len = len; L.mask = len - 1; L.hist = new Float32Array(C * len);
        return L;
      });
      const head = take(H * B * HK), headB = HB ? take(H) : null; // [H][B][HK]
      let hlen = 1; while (hlen < HK) hlen <<= 1;
      return { C, Cin, Cc, B, H, HK, layers, rechannel, head, headB, hlen, hmask: hlen - 1, hhist: new Float32Array(B * hlen), ai };
    });
    const headScale = w[p++];
    if (p !== w.length) throw new Error(`the weights don't match the layout (${w.length - p} left over)`);
    for (let i = 1; i < arrays.length; i++) {
      if (arrays[i].Cin !== arrays[i - 1].C) throw new Error('layer arrays do not connect');
      if (arrays[i].B !== arrays[i - 1].H) throw new Error('head sizes do not connect');
    }
    let rf = 1;
    for (const a of arrays) { for (const L of a.layers) rf += (L.K - 1) * L.d; rf += a.HK - 1; }

    const maxC = Math.max(...arrays.map((a) => Math.max(a.C, a.B, a.H, a.Cin))) * 2 + 2;
    const bufX = new Float32Array(maxC), bufZ = new Float32Array(maxC), bufA = new Float32Array(maxC), headAcc = new Float32Array(maxC), bufIn = new Float32Array(maxC);
    let t = 0;
    let queue = Promise.resolve();

    function step(x) {
      // condition is the input sample (condition_size is 1 for amp models)
      let inp = bufIn; inp[0] = x;
      let headIn = null; // previous array's head output (length = this array's B)
      let out = 0;
      for (const a of arrays) {
        const { C, Cin, B, layers } = a;
        // rechannel input -> C
        for (let c = 0; c < C; c++) { let s = 0; for (let j = 0; j < Cin; j++) s += a.rechannel[c * Cin + j] * inp[j]; bufX[c] = s; }
        for (let b = 0; b < B; b++) headAcc[b] = headIn ? headIn[b] : 0;
        for (const L of layers) {
          const { d, K, M, hist, mask, len, conv, convB, mix } = L;
          const pos = t & mask;
          for (let c = 0; c < C; c++) hist[c * len + pos] = bufX[c];
          // dilated causal conv + input mixin
          for (let m = 0; m < M; m++) {
            let s = convB[m] + mix[m] * x;
            const base = m * C * K;
            for (let c = 0; c < C; c++) {
              const hb = c * len, wb = base + c * K;
              for (let k = 0; k < K; k++) s += conv[wb + k] * hist[hb + ((t - (K - 1 - k) * d) & mask)];
            }
            bufZ[m] = s;
          }
          // activation (with optional gating / blending)
          if (L.gm === 'none') for (let b = 0; b < B; b++) bufA[b] = L.act(bufZ[b]);
          else if (L.gm === 'gated') for (let b = 0; b < B; b++) bufA[b] = L.act(bufZ[b]) * L.sec(bufZ[B + b]);
          else for (let b = 0; b < B; b++) { const g = L.sec(bufZ[B + b]); bufA[b] = g * L.act(bufZ[b]) + (1 - g) * bufZ[b]; }
          for (let b = 0; b < B; b++) headAcc[b] += bufA[b];
          // 1x1 + residual
          if (L.w1) for (let c = 0; c < C; c++) { let s = L.b1[c]; const wb = c * B; for (let b = 0; b < B; b++) s += L.w1[wb + b] * bufA[b]; bufX[c] += s; }
          else for (let c = 0; c < C; c++) bufX[c] += bufA[c];
        }
        // head rechannel (conv over head history, kernel HK)
        const hp = t & a.hmask;
        for (let b = 0; b < B; b++) a.hhist[b * a.hlen + hp] = headAcc[b];
        const hout = bufZ; // reuse
        for (let h = 0; h < a.H; h++) {
          let s = a.headB ? a.headB[h] : 0;
          for (let b = 0; b < B; b++) for (let k = 0; k < a.HK; k++) s += a.head[(h * B + b) * a.HK + k] * a.hhist[b * a.hlen + ((t - (a.HK - 1 - k)) & a.hmask)];
          hout[h] = s;
        }
        headIn = headAcc; for (let h = 0; h < a.H; h++) headAcc[h] = hout[h];
        // layer output feeds the next array
        for (let c = 0; c < C; c++) inp[c] = bufX[c];
        out = headAcc[0];
      }
      t++;
      return out * headScale;
    }

    return {
      name: (json.metadata && (json.metadata.name || json.metadata.modeled_by)) || 'NAM model',
      rate: json.sample_rate || 48000,
      inputDbu: json.metadata && typeof json.metadata.input_level_dbu === 'number' ? json.metadata.input_level_dbu : null,
      receptiveField: rf,
      reset() { t = 0; for (const a of arrays) { a.hhist.fill(0); for (const L of a.layers) L.hist.fill(0); } },
      // process a Float32Array; calls onProgress(0..1); yields to the UI every chunk
      // one job at a time: the model keeps its state between steps, so overlapping runs would mix
      process(input, onProgress, isCancelled) {
        const run = queue.then(() => this.processNow(input, onProgress, isCancelled));
        queue = run.catch(() => {});
        return run;
      },
      async processNow(input, onProgress, isCancelled) {
        this.reset();
        for (let i = 0; i < rf; i++) step(0); // pre-warm
        const out = new Float32Array(input.length);
        const CH = 4096;
        for (let s = 0; s < input.length; s += CH) {
          const e = Math.min(input.length, s + CH);
          for (let i = s; i < e; i++) out[i] = step(input[i]);
          if (onProgress) onProgress(e / input.length);
          await new Promise((r) => setTimeout(r, 0));
          if (isCancelled && isCancelled()) throw new Error('cancelled');
        }
        return out;
      },
      step,
    };
  };
})();
