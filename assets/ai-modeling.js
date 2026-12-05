import { solvers } from './ai-solvers.js';
import { findLastModelDisplay, fullModelToLp } from './full-model-lp.js';
import { parseSimplexLp } from './simplex-lp.js';
import { drawLpGraph } from './lp-graph.js';

const modeling = document.querySelector('.ai-modeling');
const chat = modeling.querySelector('.ai-chat');
const welcome = chat.firstElementChild;
const form = modeling.querySelector('.ai-composer');
const input = form.querySelector('textarea');
const send = form.querySelector('.ai-send');
const clear = form.querySelector('.ai-clear');
const status = form.querySelector('.ai-status');
const endpoint = modeling.dataset.endpoint;
const markdown = window.markdownit?.({ html: false });
const mathExpression = /\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]|\$\$[\s\S]+?\$\$|\$(?![\s$])(?:\\[^\n]|[^\\$\n])+?(?<!\s)\$(?![\d$])/y;
let history = [];
let pendingTypeset = Promise.resolve();
const chatGraphs = new Set();

function typesetMath(element) {
    pendingTypeset = pendingTypeset.then(async () => {
        const mathJax = window.MathJax;
        await mathJax?.startup?.promise;
        if (element.isConnected) await mathJax?.typesetPromise?.([element]);
    }).catch(error => console.warn('Could not render formulas.', error));
    return pendingTypeset;
}

function normalizeMath(expression) {
    if (expression.startsWith('\\(')) return expression;
    if (expression.startsWith('$') && !expression.startsWith('$$')) {
        // Convert explicit Markdown math without making MathJax scan prose for currency.
        return '\\(' + expression.slice(1, -1) + '\\)';
    }

    const tex = expression.slice(2, -2);
    // Leave explicit environments and escaped literal ampersands intact.
    if (/\\begin\s*\{/.test(tex) || !/(?:\\[\s\S]|[^\\&])*&/y.test(tex)) return expression;

    return '\\[\\begin{aligned}' + tex + '\\end{aligned}\\]';
}

if (markdown) {
    // Preserve a complete display when Markdown would split it at blank lines.
    markdown.block.ruler.before('paragraph', 'chat_math_block', (state, start, end, silent) => {
        if (state.sCount[start] - state.blkIndent >= 4) return false;
        const lineText = line => state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
        const first = lineText(start);
        const delimiter = first.startsWith('\\[') ? '\\]' : first.startsWith('$$') ? '$$' : '';
        if (!delimiter) return false;

        const lines = [first];
        for (let line = start; line < end; line++) {
            if (line > start) {
                const text = lineText(line);
                if (text.trim() && state.sCount[line] < state.blkIndent) return false;
                lines.push(text);
            }
            const tail = line === start ? first.slice(2) : lines[lines.length - 1];
            if (!tail.trimEnd().endsWith(delimiter)) continue;
            if (silent) return true;
            state.line = line + 1;
            state.push('chat_math_block', '', 0).content = normalizeMath(lines.join('\n').trimEnd());
            return true;
        }
        return false;
    }, { alt: ['paragraph'] });
    markdown.renderer.rules.chat_math_block = (tokens, index) =>
        '<div class="ai-display-math" tabindex="0" aria-label="Mathematical formula">' +
        markdown.utils.escapeHtml(tokens[index].content) + '</div>';

    // Keep math delimiters and TeX operators intact during Markdown parsing.
    markdown.inline.ruler.before('escape', 'chat_math', (state, silent) => {
        mathExpression.lastIndex = state.pos;
        const match = mathExpression.exec(state.src);
        if (!match || mathExpression.lastIndex > state.posMax) return false;

        if (!silent) state.push('chat_math', '', 0).content = normalizeMath(match[0]);
        state.pos = mathExpression.lastIndex;
        return true;
    });
    markdown.renderer.rules.chat_math = (tokens, index) =>
        '<span>' + markdown.utils.escapeHtml(tokens[index].content) + '</span>';
}

function addMessage(role, content) {
    const message = document.createElement('div');
    message.className = 'ai-message';
    if (role === 'user') message.classList.add('ai-message-user');
    const label = document.createElement('strong');
    label.textContent = role === 'user' ? 'You' : 'AI Modeling';
    const body = document.createElement('div');
    if (role === 'assistant' && markdown) {
        body.className = 'ai-message-markdown';
        body.innerHTML = markdown.render(content);
    } else {
        body.textContent = content;
    }
    message.append(label, body);
    chat.append(message);
    chat.scrollTop = chat.scrollHeight;
    return message;
}

function formatMathNumber(value) {
    const [mantissa, exponent] = String(value).split('e');
    return exponent === undefined ? mantissa : mantissa + '\\times 10^{' + Number(exponent) + '}';
}

function addModelTextFallback(message, reply) {
    const display = findLastModelDisplay(reply);
    if (!display) return null;
    const details = document.createElement('details');
    details.className = 'ai-model-text';
    const title = document.createElement('summary');
    title.textContent = 'View complete formula as text';
    const source = document.createElement('pre');
    source.textContent = display[0];
    details.append(title, source);
    message.append(details);
    return details;
}

function formatMathVariable(name) {
    const compact = /^([a-z])([A-Z])$/.exec(name);
    const [base, ...indices] = compact ? compact.slice(1) : name.split('_');
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(base) ||
        indices.some(index => !/^[A-Za-z0-9]+$/.test(index))) return name;
    const symbol = base.length === 1 ? base : '\\mathrm{' + base + '}';
    return '\\(' + symbol + (indices.length ? '_{' + indices.join(',') + '}' : '') + '\\)';
}

function showSolution(values, result) {
    if (Number.isFinite(result.objective)) {
        const objective = document.createElement('p');
        objective.textContent = 'Objective value: \\(z^* = ' + formatMathNumber(result.objective) + '\\)';
        values.append(objective);
    }
    const variables = result.variables?.filter(([, value]) => Number.isFinite(value));
    if (!variables?.length) return;

    const list = document.createElement('dl');
    const constraint_header = document.createElement('p');
    constraint_header.textContent = 'Decision variable values:';
    values.append(constraint_header);
    list.setAttribute('aria-label', 'Decision variable values');
    for (const [name, value] of variables) {
        const term = document.createElement('dt');
        term.textContent = formatMathVariable(name);
        if (term.textContent === name) term.className = 'tex2jax_ignore';
        const definition = document.createElement('dd');
        definition.textContent = '\\(= ' + formatMathNumber(value) + '\\)';
        list.append(term, definition);
    }
    values.append(list);
}

function addGraphButton(actions, message, model) {
    const graphModel = parseSimplexLp(model.data, { allowDiscrete: true });
    if (graphModel?.variables.length !== 2) return;

    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Draw 2D Graph';
    button.setAttribute('aria-expanded', 'false');
    const panel = document.createElement('div');
    panel.hidden = true;
    const explanation = document.createElement('p');
    const description = graphModel.discrete
        ? 'Continuous relaxation. The shaded region includes points that do not satisfy integer restrictions.'
        : 'The shaded area is the feasible region. Move slider \\(c\\) to change the dashed objective line.';
    explanation.textContent = description;
    const frame = document.createElement('div');
    frame.className = 'ai-graph-frame';
    frame.hidden = true;
    const legend = document.createElement('div');
    legend.className = 'ai-graph-axis-labels';
    legend.hidden = true;
    const graph = document.createElement('div');
    graph.className = 'ai-lp-graph';
    graph.setAttribute('aria-label', 'Graph of the linear model');
    frame.append(graph, legend);
    panel.append(explanation, frame);

    let calculator;
    button.addEventListener('click', () => {
        if (calculator) {
            panel.hidden = !panel.hidden;
            button.setAttribute('aria-expanded', String(!panel.hidden));
            return;
        }
        panel.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        if (!window.Desmos?.GraphingCalculator) {
            explanation.textContent = 'Could not load Desmos. Check your connection and try again.';
            return;
        }
        message.classList.add('ai-message-with-graph');
        frame.hidden = false;
        try {
            calculator = window.Desmos.GraphingCalculator(graph, { expressionsCollapsed: true });
            drawLpGraph(calculator, graphModel, { fit: true, axisLabels: ['', ''] });
            explanation.textContent = description;
            typesetMath(explanation);
            // legend.textContent = '\\(x\\)-axis · \\(y\\)-axis';
            // typesetMath(legend).then(() => {
            //     const labels = legend.querySelectorAll('mjx-container');
            //     legend.hidden = labels.length !== 2 || Boolean(legend.querySelector('mjx-merror'));
            // });
            chatGraphs.add(calculator);
        } catch (error) {
            calculator?.destroy();
            calculator = undefined;
            frame.hidden = true;
            explanation.textContent = 'Could not draw the model. Try again.';
            console.warn(error);
        }
    });
    actions.append(button);
    return panel;
}

function addSolverActions(message, model) {
    const availableSolvers = typeof model?.data === 'string' && model.data.trim()
        ? solvers.filter(solver => solver.format === model.format)
            .map(solver => ({ solver, input: solver.prepare ? solver.prepare(model) : model }))
            .filter(({ input }) => input !== null)
        : [];
    if (!availableSolvers.length) {
        const notice = document.createElement('p');
        notice.className = 'ai-solver-actions';
        notice.textContent = 'Could not read a solver-ready model from this reply.';
        message.append(notice);
        return;
    }

    const actions = document.createElement('div');
    actions.className = 'ai-solver-actions';
    const summary = document.createElement('p');
    summary.setAttribute('role', 'status');
    const values = document.createElement('div');
    const buttons = availableSolvers.map(({ solver, input }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = solver.label ?? ('Solve with ' + solver.name);
        button.addEventListener('click', async () => {
            buttons.forEach(control => { control.disabled = true; });
            summary.textContent = 'Solving with ' + solver.name + '…';
            window.MathJax?.typesetClear?.([values]);
            values.replaceChildren();

            try {
                const result = await solver.solve(input);
                if (!message.isConnected) return;
                summary.textContent = solver.name + ' · ' + result.status;
                showSolution(values, result);
                await typesetMath(values);
            } catch (error) {
                summary.textContent = error.message;
            } finally {
                buttons.forEach(control => { control.disabled = false; });
                if (message.isConnected) {
                    const resultEnd = values.lastElementChild ? values : summary;
                    const viewportBottom = chat.getBoundingClientRect().top + chat.clientTop + chat.clientHeight;
                    chat.scrollTop += resultEnd.getBoundingClientRect().bottom - viewportBottom + 12;
                }
            }
        });
        return button;
    });
    const note = document.createElement('p');
    note.className = 'ai-solver-note';
    note.textContent = 'HiGHS is an open-source solver. Simplex1 implements the standard textbook simplex method. Simplex2 is an entry-level industrial solver.';
    actions.append(...buttons);
    const graphPanel = addGraphButton(actions, message, model);
    actions.append(note, summary, values);
    if (graphPanel) actions.append(graphPanel);
    message.append(actions);
}

clear.addEventListener('click', () => {
    history = [];
    for (const calculator of chatGraphs) calculator.destroy();
    chatGraphs.clear();
    window.MathJax?.typesetClear?.([chat]);
    chat.replaceChildren(welcome);
    status.textContent = '';
    input.value = '';
    input.focus();
});

form.addEventListener('submit', async event => {
    event.preventDefault();
    const content = input.value.trim();
    if (send.disabled || !content) return;
    if (!endpoint) {
        status.textContent = 'The AI modeling endpoint has not been configured.';
        return;
    }

    const messages = [...history.slice(-8), { role: 'user', content }];
    const pending = addMessage('user', content);
    input.value = '';
    input.readOnly = true;
    send.disabled = true;
    clear.disabled = true;
    status.textContent = 'Generating model…';

    const unavailable = 'The modeling service is unavailable. Please try again later.';
    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messages }),
            signal: AbortSignal.timeout(100000)
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || typeof result?.reply !== 'string') {
            status.textContent = result?.error || unavailable;
            pending.remove();
            input.value = content;
            return;
        }

        history = [...messages, { role: 'assistant', content: result.reply }];
        const reply = addMessage('assistant', result.reply);
        status.textContent = '';
        const convertedLp = fullModelToLp(result.reply);
        const model = convertedLp ? { format: 'cplex-lp', data: convertedLp } : result.model;
        const modelText = addModelTextFallback(reply, result.reply);
        addSolverActions(reply, model);
        await typesetMath(reply);
        const displays = reply.querySelectorAll('.ai-display-math, mjx-container[display="true"]');
        const lastDisplay = displays[displays.length - 1];
        const formula = lastDisplay?.closest('.ai-display-math') ?? lastDisplay;
        const rendered = formula?.matches('mjx-container') ? formula : formula?.querySelector('mjx-container');
        if (modelText && (!rendered || rendered.querySelector('mjx-merror'))) modelText.open = true;
        const scrollTarget = modelText?.open ? modelText : formula;
        if (window.matchMedia('(max-width: 768px)').matches && scrollTarget) {
            // Keep the beginning of a tall model in view, even with solver controls below it.
            chat.scrollTop += scrollTarget.getBoundingClientRect().top - chat.getBoundingClientRect().top -
                chat.clientTop - 8;
        } else {
            chat.scrollTop = chat.scrollHeight;
        }
    } catch {
        pending.remove();
        input.value = content;
        status.textContent = unavailable;
    } finally {
        input.readOnly = false;
        send.disabled = false;
        clear.disabled = false;
    }
});
