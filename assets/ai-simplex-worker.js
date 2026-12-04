importScripts('./simplex.js');

const statusNames = ['Optimal', 'Unbounded', 'Infeasible', 'Cycling'];

function solveUnconstrained(model) {
    const direction = model.direction === 1 ? 1 : -1;
    const unbounded = model.objective.some((coefficient, index) =>
        (direction * coefficient > 0 && model.signs[index] !== 1) ||
        (direction * coefficient < 0 && model.signs[index] !== 0));
    if (unbounded) return { status: 'Unbounded' };
    return { status: 'Optimal', objective: model.offset, variables: model.variables.map(name => [name, 0]) };
}

async function solve(model) {
    if (model.infeasible) return { status: 'Infeasible' };
    if (!model.matrix.length) return solveUnconstrained(model);

    // Keep the native solver's columns nonnegative and reconstruct the original
    // variable order here. A free variable is represented by positive and negative parts.
    const columns = model.signs.flatMap((sign, index) =>
        sign === 2 ? [[index, 1], [index, -1]] : [[index, sign === 1 ? -1 : 1]]);
    const expand = row => columns.map(([index, sign]) => row[index] * sign);
    const wasm = await simplexModule();
    const allocations = [];
    function retain(allocation) {
        allocations.push(allocation);
        return allocation;
    }
    function makeVector(Vector, values) {
        const vector = retain(new Vector());
        for (const value of values) vector.push_back(value);
        return vector;
    }
    try {
        const objective = makeVector(wasm.VectorDouble, expand(model.objective));
        const matrix = retain(new wasm.VectorVectorDouble());
        for (const row of model.matrix) matrix.push_back(makeVector(wasm.VectorDouble, expand(row)));
        const rhs = makeVector(wasm.VectorDouble, model.rhs);
        const senses = makeVector(wasm.VectorInt, model.senses);
        const signs = makeVector(wasm.VectorInt, columns.map(() => 0));
        // Use the Bland pivot rule available on the standalone solver page.
        const simplex = retain(new wasm.Simplex(model.direction, objective, matrix, rhs, senses, signs, 1));
        simplex.standardize();
        simplex.solve();
        const status = statusNames[simplex.getStatus()] ?? 'Unknown status';
        if (status !== 'Optimal') return { status };

        const values = retain(simplex.getOptSolution());
        const optimum = simplex.getOptValue() + model.offset;
        if (values.size() !== columns.length || !Number.isFinite(optimum)) {
            throw new Error('Invalid simplex solution.');
        }
        const original = model.variables.map(() => 0);
        columns.forEach(([index, sign], column) => { original[index] += sign * values.get(column); });
        const variables = model.variables.map((name, index) => [name, original[index]]);
        if (variables.some(([, value]) => !Number.isFinite(value))) throw new Error('Invalid simplex solution.');
        return { status, objective: optimum, variables };
    } finally {
        for (const allocation of allocations.reverse()) allocation.delete();
    }
}

self.onmessage = async ({ data }) => {
    try {
        self.postMessage(await solve(data));
    } catch (error) {
        console.error(error);
        self.postMessage({ error: 'The project Simplex solver could not complete this model. Try HiGHS.' });
    }
};
