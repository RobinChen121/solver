import { parseSimplexLp } from './simplex-lp.js';

const discreteSection = /^[ \t]*(?:bin(?:ary|aries)?|gen(?:erals?)?|int(?:egers?)?|semi(?:-?continuous)?|sos)(?:[ \t]+[A-Za-z_][A-Za-z0-9_.]*)*[ \t]*(?:\\[^\r\n]*)?$/im;

function solveInWorker(name, url, data, options) {
    return new Promise((resolve, reject) => {
        const worker = new Worker(url, options);
        const timeout = setTimeout(() => finish(reject, new Error(name + ' timed out.')), 45000);

        function finish(complete, value) {
            clearTimeout(timeout);
            worker.terminate();
            complete(value);
        }

        worker.onmessage = ({ data }) => {
            if (data.error) finish(reject, new Error(data.error));
            else finish(resolve, data);
        };
        worker.onerror = () => finish(reject, new Error('Could not start ' + name + '. Please try again.'));
        worker.postMessage(data);
    });
}

// Adapters accept { format, data } by default. Optional prepare(model) can translate the
// input or return null if the model is unsupported.
// Solve returns { status, objective?, variables? }.
// Variables are an array of [name, value] pairs. Include solution values only when valid.
export const solvers = [
    {
        name: 'HiGHS',
        format: 'cplex-lp',
        solve: model => solveInWorker('HiGHS', new URL('./ai-highs-worker.js', import.meta.url),
            model.data, { type: 'module' })
    },
    {
        name: "Zhen's Simplex1",
        format: 'cplex-lp',
        prepare: model => parseSimplexLp(model.data),
        solve: model => solveInWorker('Project Simplex', new URL('./ai-simplex-worker.js', import.meta.url), model)
    },
    {
        name: "Zhen's Simplex2",
        label: "Solve by Zhen's Simplex2",
        format: 'cplex-lp',
        prepare: model => discreteSection.test(model.data) ? null : model.data,
        solve: lp => solveInWorker("Zhen's Simplex2", new URL('./ai-simplex2-worker.js', import.meta.url), lp)
    }
];
