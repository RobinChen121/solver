const runtimeUrl = 'https://cdn.jsdelivr.net/npm/highs@1.16.0/build/';

self.onmessage = async ({ data: lp }) => {
    let highs;
    try {
        const { default: loadHighs } = await import(runtimeUrl + 'highs.mjs');
        highs = await loadHighs({ locateFile: file => runtimeUrl + file });
    } catch (error) {
        console.error(error);
        self.postMessage({ error: 'Could not load HiGHS. Check your connection and try again.' });
        return;
    }

    try {
        const result = highs.solve(lp, { output_flag: false, time_limit: 15 });
        const solution = { status: result.Status };
        if (result.Status === 'Optimal') {
            solution.objective = result.ObjectiveValue;
            solution.variables = Object.entries(result.Columns).map(([name, column]) => [name, column.Primal]);
        }
        self.postMessage(solution);
    } catch (error) {
        console.error(error);
        self.postMessage({ error: 'HiGHS could not solve the generated LP. Ask the assistant to check the model.' });
    }
};
