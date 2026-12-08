// Intl 是 JavaScript 内置的国际化对象，名字来自 Internationalization。它提供工具，按不同语言和地区的习惯显示数字、日期和货币
// 第一个参数 undefined 表示使用浏览器的默认地区格式。同一个数字在不同地区可能显示为 1,000.50 或 1.000,50
// maximumFractionDigits: 2 表示最多显示两位小数，minimumFractionDigits: 2 表示至少显示两位小数，它们都是 Intl.NumberFormat 的选项
const formatQuantity = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const formatCost = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// 把坐标轴上的大数字缩写 (1250000 → 1.25M)，最多显示两位小数
const formatTick = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 2 });


// 在 function 前加 export，就是把这个函数公开给其他 JavaScript 模块，让它们可以用 import 导入。
// 另一个函数可以这样调用 import { eoqModel } from './inventory-theory.js';
// const result = eoqModel({ demand: 12000, ordering: 75, holding: 3, purchase: 0 });
export function eoqModel({ demand, ordering, holding, purchase }) {
    const optimum = Math.sqrt(2 * demand * ordering / holding);
    const fixed = demand * purchase;
    return {
        optimum,
        range: [optimum / 4, optimum * 3],
        costs(quantity) {
            const orderingCost = demand * ordering / quantity;
            const holdingCost = holding * quantity / 2;
            return [fixed + orderingCost + holdingCost, orderingCost, holdingCost];
        }
    };
}

const density = z => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);

// Approximate the normal tail directly so small probabilities avoid cancellation.
function normalTail(z) {
    if (z === 0) return 0.5;
    if (z < 0) return 1 - normalTail(-z);
    const t = 1 / (1 + z / (2 * Math.SQRT2));
    const exponent = -z * z / 2 - 1.26551223 + t * (1.00002368 + t * (0.37409196 +
        t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 +
        t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))));
    return t * Math.exp(exponent) / 2;
}

function normalQuantile(upperWeight, lowerWeight) {
    if (upperWeight === lowerWeight) return 0;
    const ratio = Math.min(upperWeight, lowerWeight) / Math.max(upperWeight, lowerWeight);
    const tail = ratio / (1 + ratio);
    let low = 0;
    let high = 40;
    for (let step = 0; step < 55; step++) {
        const middle = (low + high) / 2;
        if (normalTail(middle) > tail) low = middle;
        else high = middle;
    }
    return (lowerWeight > upperWeight ? 1 : -1) * (low + high) / 2;
}

export function safetyStockModel({ mean, deviation, leadTime, serviceLevel }) {
    const leadDemand = mean * leadTime;
    const probability = serviceLevel / 100;
    const z = normalQuantile((100 - serviceLevel) / 100, probability);
    const stock = deviation * Math.sqrt(leadTime) * z;
    return { leadDemand, stock, reorderPoint: leadDemand + stock };
}

function normalNewsvendor({ mean, deviation, overage, underage }) {
    const optimum = deviation ? Math.max(0, mean + deviation * normalQuantile(overage, underage)) : mean;
    // Clipping negative demand to zero leaves shortage unchanged for Q >= 0.
    // It removes this expected negative-demand contribution from overage.
    const standardizedMean = deviation ? mean / deviation : 0;
    const correction = deviation * density(standardizedMean) - mean * normalTail(standardizedMean);
    return {
        optimum,
        range: [0, Math.max(1, mean + 3 * deviation, optimum + 2 * deviation, optimum * 1.5)],
        costs(quantity) {
            let excess = Math.max(0, quantity - mean);
            let shortage = Math.max(0, mean - quantity);
            if (deviation) {
                const z = (quantity - mean) / deviation;
                const spread = deviation * density(z);
                excess = Math.max(0, spread + (quantity - mean) * normalTail(-z) - correction);
                shortage = Math.max(0, spread + (mean - quantity) * normalTail(z));
            }
            const excessCost = overage * excess;
            const shortageCost = underage * shortage;
            return [excessCost + shortageCost, excessCost, shortageCost];
        }
    };
}

function discreteNewsvendor(minimum, maximum, probabilities, losses, { overage, underage }) {
    let low = minimum;
    let high = maximum;
    while (low < high) {
        const middle = low + Math.floor((high - low) / 2);
        const [below, above] = probabilities(middle);
        if (overage * below >= underage * above) high = middle;
        else low = middle + 1;
    }
    return {
        optimum: low,
        range: [0, Math.max(1, maximum)],
        integer: true,
        costs(quantity) {
            const [excess, shortage] = losses(quantity);
            const excessCost = overage * excess;
            const shortageCost = underage * shortage;
            return [excessCost + shortageCost, excessCost, shortageCost];
        }
    };
}

function uniformNewsvendor(parameters) {
    const { lower, upper } = parameters;
    const count = upper - lower + 1;
    const mean = lower + (upper - lower) / 2;
    const model = discreteNewsvendor(lower, upper, quantity => [
        (quantity - lower + 1) / count, (upper - quantity) / count
    ], quantity => {
        if (quantity <= lower) return [0, mean - quantity];
        if (quantity >= upper) return [quantity - mean, 0];
        const below = quantity - lower;
        const above = upper - quantity;
        return [below / count * (below + 1) / 2, above / count * (above + 1) / 2];
    }, parameters);
    const padding = Math.max(1, Math.ceil((upper - lower) / 5), Math.ceil(upper / 10));
    model.range[1] = Math.min(Number.MAX_SAFE_INTEGER, upper + padding);
    return model;
}

function poissonNewsvendor(parameters) {
    const { rate } = parameters;
    if (rate === 0) return uniformNewsvendor({ ...parameters, lower: 0, upper: 0 });

    // Generate weights outward from the mode to avoid underflow in exp(-rate).
    // The window covers the tails to floating-point precision within the supported rates.
    const mode = Math.floor(rate);
    const radius = Math.ceil(40 * Math.sqrt(rate) + 100);
    const first = Math.max(0, mode - radius);
    const last = mode + radius;
    const length = last - first + 1;
    const weights = new Float64Array(length);
    const modeIndex = mode - first;
    weights[modeIndex] = 1;
    let total = 1;
    for (let i = modeIndex; i > 0; i--) {
        weights[i - 1] = weights[i] * ((first + i) / rate);
        total += weights[i - 1];
    }
    for (let i = modeIndex + 1; i < length; i++) {
        weights[i] = weights[i - 1] * (rate / (first + i));
        total += weights[i];
    }

    const below = new Float64Array(length);
    const above = new Float64Array(length);
    const excess = new Float64Array(length);
    const shortage = new Float64Array(length);
    below[0] = weights[0] / total;
    for (let i = 1; i < length; i++) {
        excess[i] = excess[i - 1] + below[i - 1];
        below[i] = below[i - 1] + weights[i] / total;
    }
    for (let i = length - 2; i >= 0; i--) {
        above[i] = above[i + 1] + weights[i + 1] / total;
        shortage[i] = shortage[i + 1] + above[i];
    }
    const model = discreteNewsvendor(first, last, quantity => [below[quantity - first], above[quantity - first]],
        quantity => {
            if (quantity < first) return [0, rate - quantity];
            if (quantity > last) return [quantity - rate, 0];
            return [excess[quantity - first], shortage[quantity - first]];
        }, parameters);
    model.range[1] = Math.max(1, Math.ceil(rate + 3 * Math.sqrt(rate)), model.optimum + 1);
    return model;
}

export function newsvendorModel(parameters) {
    if (parameters.distribution === 'uniform') return uniformNewsvendor(parameters);
    if (parameters.distribution === 'poisson') return poissonNewsvendor(parameters);
    return normalNewsvendor(parameters);
}

const models = {
    eoq: {
        calculate: eoqModel,
        positive: ['demand', 'ordering', 'holding'],
        error: 'Enter positive demand, ordering, and holding costs, and a purchase cost of zero or more.',
        costLabel: 'Annual total cost',
        labels: ['Total cost', 'Fixed Ordering cost', 'Holding cost'],
        chartAxis: 'Cost per year'
    },
    newsvendor: {
        calculate: newsvendorModel,
        positive: ['overage', 'underage'],
        error: 'Enter valid demand parameters and positive overage and underage costs.',
        costLabel: 'Expected total cost',
        labels: ['Total expected cost', 'Expected overage cost', 'Expected underage cost'],
        chartAxis: 'Expected cost per period'
    }
};

function svgNode(tag, attributes = {}, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [attribute, value] of Object.entries(attributes)) node.setAttribute(attribute, value);
    if (text !== undefined) node.textContent = text;
    return node;
}

function drawCostChart(svg, samples, model, axisLabel) {
    const left = 66, right = 698, top = 30, bottom = 292;
    const [min, max] = model.range;
    const peak = Math.max(...samples.map(([, total]) => total));
    const ymax = Math.min(Number.MAX_VALUE, peak * 1.05) || 1;
    const x = quantity => left + (quantity - min) / (max - min) * (right - left);
    const y = cost => bottom - cost / ymax * (bottom - top);
    const line = (x1, y1, x2, y2, className) => svgNode('line', { x1, y1, x2, y2, class: className });
    const text = (x, y, value, anchor = 'start') => svgNode('text', { x, y, 'text-anchor': anchor }, value);

    svg.replaceChildren(text(left, 17, axisLabel), text((left + right) / 2, 335, 'Order quantity (units)', 'middle'));
    for (let tick = 0; tick <= 5; tick++) {
        const quantity = min + (max - min) * tick / 5;
        const cost = ymax * (tick / 5);
        const dx = x(quantity);
        const dy = y(cost);
        svg.append(line(left, dy, right, dy, 'inventory-grid'), text(left - 9, dy + 4, formatTick.format(cost), 'end'),
            line(dx, top, dx, bottom, 'inventory-grid'), text(dx, bottom + 20, formatTick.format(quantity), 'middle'));
    }
    for (const series of [2, 1, 0]) {
        const points = samples.map(([quantity, ...costs]) => x(quantity) + ',' + y(costs[series])).join(' ');
        svg.append(svgNode('polyline', { class: 'inventory-series inventory-series-' + series, points }));
    }
    const bestX = x(model.optimum);
    const bestY = y(model.costs(model.optimum)[0]);
    const optimum = svgNode('circle', { cx: bestX, cy: bestY, r: 5, class: 'inventory-optimal' });
    optimum.append(svgNode('title', {}, 'Optimal order quantity'));
    svg.append(line(bestX, bestY, bestX, bottom, 'inventory-optimal-guide'), optimum);
    const guide = line(0, top, 0, bottom, 'inventory-guide');
    const marker = svgNode('circle', { r: 7, class: 'inventory-marker' });
    svg.append(guide, marker);

    return {
        update(quantity, cost) {
            const cx = x(quantity);
            guide.setAttribute('x1', cx);
            guide.setAttribute('x2', cx);
            marker.setAttribute('cx', cx);
            marker.setAttribute('cy', y(cost));
        },
        quantityAt(event) {
            const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
            return min + (max - min) * Math.min(1, Math.max(0, (point.x - left) / (right - left)));
        }
    };
}

function initialize(section, template) {
    const definition = models[section.dataset.inventory];
    section.querySelector('[data-calculator]').append(template.content.cloneNode(true));
    const get = selector => section.querySelector(selector);
    const inputs = [...section.querySelectorAll('input[type="number"]')];
    const distribution = get('select[name="distribution"]');
    const slider = get('input[type="range"]');
    slider.id = section.id + '-order-quantity';
    get('.inventory-control label').htmlFor = slider.id;
    const quantityLabel = get('output');
    const svg = get('svg');
    const error = get('.inventory-error');
    const analysis = get('.inventory-analysis');
    const current = get('[data-current]');
    get('[data-cost-label]').textContent = definition.costLabel;
    const legend = get('.inventory-legend');
    [...definition.labels, 'Optimum'].forEach((label, index) => {
        const item = document.createElement('li');
        item.className = 'inventory-series-' + index;
        item.textContent = label;
        legend.append(item);
    });
    let model;
    let chart;
    let followOptimum = true;

    function select(quantity) {
        slider.value = model.integer ? Math.round(quantity) : quantity;
        const selected = slider.valueAsNumber;
        const cost = model.costs(selected)[0];
        quantityLabel.textContent = formatQuantity.format(selected) + ' units';
        slider.setAttribute('aria-valuetext', quantityLabel.textContent);
        current.textContent = formatCost.format(cost);
        chart.update(selected, cost);
    }

    function recalculate() {
        const active = inputs.filter(input => !input.disabled);
        const parameters = Object.fromEntries(active.map(input => [input.name, input.valueAsNumber]));
        parameters.distribution = distribution?.value;
        let message = '';
        if (active.some(input => !input.validity.valid) || definition.positive.some(name => !(parameters[name] > 0))) {
            message = definition.error;
        } else if (parameters.distribution === 'uniform' && parameters.lower > parameters.upper) {
            message = 'Minimum demand must be less than or equal to maximum demand.';
        } else {
            model = definition.calculate(parameters);
            const [min, max] = model.range;
            const grid = Array.from({ length: 101 }, (_, index) => min + (max - min) * (index / 100));
            const quantities = [...new Set([model.optimum, ...grid.map(q => model.integer ? Math.round(q) : q)])];
            quantities.sort((a, b) => a - b);
            const samples = quantities.map(quantity => [quantity, ...model.costs(quantity)]);
            if (min < max && samples.every(sample => sample.every(Number.isFinite))) {
                const previous = slider.valueAsNumber;
                slider.min = min;
                slider.max = max;
                slider.step = model.integer ? '1' : 'any';
                chart = drawCostChart(svg, samples, model, definition.chartAxis);
                get('[data-minimum]').textContent = formatCost.format(model.costs(model.optimum)[0]);
                get('[data-optimum]').textContent = formatQuantity.format(model.optimum) + ' units';
                select(followOptimum ? model.optimum : previous);
            } else {
                message = 'These inputs exceed the chart’s numeric range. Enter smaller or less extreme values.';
            }
        }
        error.textContent = message;
        error.hidden = !message;
        analysis.hidden = Boolean(message);
    }

    inputs.forEach(input => input.addEventListener('input', recalculate));
    function updateDistribution() {
        section.querySelectorAll('[data-distribution]').forEach(label => {
            label.hidden = label.dataset.distribution !== distribution.value;
            label.querySelector('input').disabled = label.hidden;
        });
        followOptimum = true;
        recalculate();
    }
    distribution?.addEventListener('change', updateDistribution);
    slider.addEventListener('input', () => {
        followOptimum = false;
        select(slider.valueAsNumber);
    });
    get('button').addEventListener('click', () => {
        followOptimum = true;
        select(model.optimum);
    });
    function chooseFromChart(event) {
        followOptimum = false;
        select(chart.quantityAt(event));
    }
    svg.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        svg.setPointerCapture(event.pointerId);
        chooseFromChart(event);
    });
    svg.addEventListener('pointermove', event => {
        if (svg.hasPointerCapture(event.pointerId)) chooseFromChart(event);
    });
    if (distribution) updateDistribution();
    else recalculate();
}

function initializeSafetyStock(section) {
    const inputs = [...section.querySelectorAll('input')];
    const results = section.querySelector('.inventory-results');
    const error = section.querySelector('.inventory-error');

    function update() {
        const parameters = Object.fromEntries(inputs.map(input => [input.name, input.valueAsNumber]));
        let message = '';
        if (inputs.some(input => !input.validity.valid) || parameters.serviceLevel >= 100) {
            message = 'Enter nonnegative demand and lead time, and a cycle service level from 50% to below 100%.';
        } else {
            const { leadDemand, stock, reorderPoint } = safetyStockModel(parameters);
            if ([leadDemand, stock, reorderPoint].every(Number.isFinite)) {
                section.querySelector('[data-lead-demand]').textContent = formatQuantity.format(leadDemand) + ' units';
                section.querySelector('[data-safety-stock]').textContent = formatQuantity.format(stock) + ' units';
                section.querySelector('[data-reorder-point]').textContent = formatQuantity.format(reorderPoint) + ' units';
            } else {
                message = 'These inputs exceed the calculator’s numeric range.';
            }
        }
        error.textContent = message;
        error.hidden = !message;
        results.hidden = Boolean(message);
    }

    inputs.forEach(input => input.addEventListener('input', update));
    update();
}

if (typeof document !== 'undefined') {
    const template = document.querySelector('#inventory-calculator');
    document.querySelectorAll('[data-inventory]').forEach(section => initialize(section, template));
    const safetyStock = document.querySelector('#safety-stock');
    if (safetyStock) initializeSafetyStock(safetyStock);
    const mathJax = window.MathJax;
    mathJax?.startup?.promise?.then(() => mathJax.typesetPromise?.(
        Array.from(document.querySelectorAll('.inventory-control label'))
    )).catch(error => console.warn('Could not typeset inventory controls.', error));
}
