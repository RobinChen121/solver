importScripts('./simplex_industry.js');

self.onmessage = async ({ data: lp }) => {
    try {
        // The generated loader requests solver3.wasm, which is published under this name.
        const solver = await createSolver3({
            locateFile: () => new URL('./simplex_industry.wasm', self.location.href).href
        });
        const result = solver.solveModel('model.lp', lp);
        if (result.status === 'error') {
            self.postMessage({ error: result.message || "Zhen's Simplex2 could not solve this LP." });
            return;
        }
        if (typeof result.status !== 'string' || !result.status) throw new Error('Missing solve status.');
        const status = result.status[0].toUpperCase() + result.status.slice(1);
        if (result.status !== 'optimal') {
            self.postMessage({ status });
            return;
        }

        const variables = result.variables.map(({ name, value }) => [name, value]);
        if (!Number.isFinite(result.objectiveValue) ||
            variables.some(([name, value]) => typeof name !== 'string' || !Number.isFinite(value))) {
            throw new Error('Invalid simplex solution.');
        }
        self.postMessage({ status, objective: result.objectiveValue, variables });
    } catch (error) {
        console.error(error);
        self.postMessage({ error: "Zhen's Simplex2 could not load or solve this LP." });
    }
};
