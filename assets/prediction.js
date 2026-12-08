const numberFormat = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 7 });
const axisFormat = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4, notation: 'compact' });

export function exponentialSmoothing(observations, alpha, horizon) {
    let level = observations[0];
    const fitted = [];
    let absoluteError = 0;
    for (let index = 1; index < observations.length; index++) {
        const actual = observations[index];
        fitted.push(level);
        absoluteError += Math.abs(actual - level) / (observations.length - 1);
        level = alpha * actual + (1 - alpha) * level;
    }
    return { fitted, forecast: Array(horizon).fill(level), mae: absoluteError };
}

function readObservations(text) {
    const tokens = text.trim().split(/[\s,，、;；]+/).filter(Boolean);
    if (tokens.length < 2 || tokens.length > 500) return null;
    const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
    const values = tokens.map(token => numeric.test(token) ? Number(token) : NaN);
    return values.every(Number.isFinite) ? values : null;
}

function svgNode(tag, attributes, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
}

function drawChart(svg, observations, { fitted, forecast }) {
    const left = 75, right = 692, top = 24, bottom = 286;
    const count = observations.length + forecast.length;
    const x = period => left + (period - 1) / (count - 1) * (right - left);
    const scale = Math.max(...observations.map(Math.abs)) || 1;
    const normalized = observations.map(value => value / scale);
    const low = Math.min(...normalized);
    const high = Math.max(...normalized);
    const padding = (high - low) * .08 || .2;
    const y = value => bottom - (value / scale - low + padding) / (high - low + 2 * padding) * (bottom - top);
    const line = (x1, y1, x2, y2, className) => svgNode('line', { x1, y1, x2, y2, class: className });
    const text = (x, y, label, anchor = 'start') => svgNode('text', { x, y, 'text-anchor': anchor }, label);
    const boundary = x(observations.length + .5);
    svg.replaceChildren(svgNode('rect', {
        x: boundary, y: top, width: right - boundary, height: bottom - top, class: 'prediction-shade'
    }), text(left, 15, 'Value'), text((left + right) / 2, 331, 'Period', 'middle'));

    for (let tick = 0; tick <= 5; tick++) {
        const value = (low + (high - low) * tick / 5) * scale;
        if (low === high && tick !== 0) continue;
        const dy = y(value);
        const label = value !== 0 && Math.abs(value) < .001 ? value.toExponential(1) : axisFormat.format(value);
        svg.append(line(left, dy, right, dy, 'prediction-grid'), text(left - 9, dy + 4, label, 'end'));
    }
    const periods = new Set(Array.from({ length: 7 }, (_, index) => 1 + Math.round((count - 1) * index / 6)));
    for (const period of periods) {
        svg.append(line(x(period), top, x(period), bottom, 'prediction-grid'),
            text(x(period), bottom + 21, String(period), 'middle'));
    }
    svg.append(line(left, bottom, right, bottom, 'prediction-axis'), line(left, top, left, bottom, 'prediction-axis'));

    function series(values, firstPeriod, className, name, showPoints = true) {
        const points = values.map((value, index) => [x(firstPeriod + index), y(value)]);
        svg.append(svgNode('polyline', {
            points: points.map(point => point.join(',')).join(' '), class: 'prediction-line ' + className
        }));
        if (!showPoints) return;
        for (const [index, [cx, cy]] of points.entries()) {
            const dot = svgNode('circle', { cx, cy, r: 3.5, class: 'prediction-dot ' + className });
            dot.append(svgNode('title', {}, name + ', period ' + (firstPeriod + index) + ': ' + numberFormat.format(values[index])));
            svg.append(dot);
        }
    }

    series(observations, 1, 'prediction-actual', 'Observed', observations.length <= 60);
    series(fitted, 2, 'prediction-fitted', 'One-step fit', fitted.length <= 60);
    svg.append(line(x(observations.length), y(forecast[0]), x(observations.length + 1), y(forecast[0]),
        'prediction-line prediction-future'));
    series(forecast, observations.length + 1, 'prediction-future', 'Forecast');
}

if (typeof document !== 'undefined') {
    const get = id => document.getElementById('prediction-' + id);
    const values = get('values');
    const alpha = get('alpha');
    const horizon = get('horizon');
    function update() {
        get('alpha-value').textContent = alpha.valueAsNumber.toFixed(2);
        const observations = readObservations(values.value);
        const message = !observations ? 'Enter 2 to 500 valid numbers in time order.' :
            !horizon.validity.valid ? 'Enter a whole number of forecast periods from 1 to 24.' : '';
        const error = get('error');
        error.hidden = !message;
        error.textContent = message;
        get('results').hidden = Boolean(message);
        if (message) return;

        const result = exponentialSmoothing(observations, alpha.valueAsNumber, horizon.valueAsNumber);
        get('next').textContent = numberFormat.format(result.forecast[0]);
        get('mae').textContent = numberFormat.format(result.mae);
        drawChart(get('chart'), observations, result);
    }
    [values, alpha, horizon].forEach(input => input.addEventListener('input', update));
    update();
}
