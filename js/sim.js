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
    run(netlist) {
      const job = queue.then(async () => {
        await W.sim.start();
        sim.setNetList(netlist);
        let result = null;
        try { result = await sim.runSim(); } catch (e) { return { result: null, errors: [String(e && e.message || e)] }; }
        const errors = sim.getError() || [];
        if (!result || !result.data || !result.data.length) result = null;
        return { result, errors };
      });
      queue = job.catch(() => {});
      return job;
    },
  };
})();
