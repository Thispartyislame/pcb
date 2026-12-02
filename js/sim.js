// Wrapper around the ngspice engine (EEcircuit-engine). Runs one job at a time.
(function () {
  const W = (window.W = window.W || {});
  let sim = null, ready = null, queue = Promise.resolve();

  W.sim = {
    start() {
      if (ready) return ready;
      ready = (async () => {
        const E = window['EEcircuit-engine'];
        if (!E) throw new Error('Simulator file did not load');
        sim = new E.Simulation();
        await sim.start();
      })();
      return ready;
    },
    isReady: () => !!sim && sim.isInitialized(),
    // -> { result | null, errors: [] }
    // A transient that stops with "timestep too small" (a stiff moment, e.g. clipping diodes switching
    // hard; it depends on exact values, so any circuit can hit it) returns only part of the run. Retry
    // with slightly looser absolute tolerances (0.1 nA, 10 uV, far below audio levels), then with the
    // gear integration method and a tiny capacitance on every node. Measured: these get through runs
    // that fail as they are, and match normal runs within 0.2% on most starters where both work.
    run(netlist) {
      // The engine prints each of its messages with console.error(text) right after adding it to its
      // info log. During a try, only those engine messages are held back (so a failed first try that
      // a retry fixes leaves no error in the console); anything else logged meanwhile passes through.
      // If every retry also fails, the FIRST try's errors and messages are reported (the original
      // "timestep too small", not whatever a retry with other options said).
      const once = async (net) => {
        const logs = [], ce = console.error;
        const fromEngine = (a) => {
          if (a.length !== 1 || typeof a[0] !== 'string') return false;
          let info = '';
          try { info = sim.getInfo() || ''; } catch { return false; }
          const tail = info.slice(-(a[0].length + 8));
          return tail.includes(a[0]);
        };
        console.error = function (...a) { if (fromEngine(a)) logs.push(a); else ce.apply(console, a); };
        try {
          sim.setNetList(net);
          let result = null;
          try { result = await sim.runSim(); } catch (e) { return { result: null, errors: [String(e && e.message || e)], logs }; }
          const errors = (sim.getError() || []).slice();
          if (!result || !result.data || !result.data.length) result = null;
          return { result, errors, logs };
        } finally { console.error = ce; }
      };
      const done = (r) => { for (const a of r.logs) console.error(...a); return { result: r.result, errors: r.errors }; };
      const stuck = (r) => /timestep too small/i.test((r.errors || []).join(' '));
      const job = queue.then(async () => {
        await W.sim.start();
        const r = await once(netlist);
        if (stuck(r) && /^\.tran/im.test(netlist)) {
          const opt = (s, add) => (/^\.options/im.test(s) ? s.replace(/^\.options/im, '.options ' + add) : s.replace(/^(\.tran)/im, `.options ${add}\n$1`));
          for (const add of ['abstol=1e-10 vntol=1e-5', 'method=gear cshunt=1e-15', 'method=gear abstol=1e-10 vntol=1e-5 cshunt=1e-15']) {
            const r2 = await once(opt(netlist, add));
            if (r2.result && !stuck(r2)) return done(r2); // a retry only counts when it ran through
          }
        }
        return done(r);
      });
      queue = job.catch(() => {});
      return job;
    },
  };
})();
