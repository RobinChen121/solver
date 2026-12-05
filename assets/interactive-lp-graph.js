const colors = ['#007f8b', '#8351db', '#cb376b', '#387546', '#315cba'];
const format = value => String(Number(value.toPrecision(6)));
const dot = ([a, b], [x, y]) => a * x + b * y;
const tolerance = 1e-9;

function equation([x, y], rhs, names, number = format) {
    const terms = [x, y].flatMap((coefficient, index) => {
        if (!coefficient) return [];
        const magnitude = Math.abs(coefficient);
        return [(coefficient < 0 ? '-' : '+') + (magnitude === 1 ? '' : number(magnitude) + ' ') + names[index]];
    });
    return (terms.join(' ').replace(/^\+/, '') || '0') + ' = ' + number(rhs);
}

function texName(name) {
    // CPLEX LP identifiers may contain underscores and periods.
    if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name)) return '\\text{' + name.replace(/[^A-Za-z0-9₀-₉]/g, '') + '}';
    const [base, ...subscripts] = name.split('_');
    const symbol = base.length === 1 ? base : '\\mathrm{' + base + '}';
    return base && subscripts.every(Boolean) && subscripts.length
        ? symbol + '_{\\mathrm{' + subscripts.join(',') + '}}'
        : name.includes('_') ? '\\mathrm{' + name.replaceAll('_', '\\_') + '}' : symbol;
}

function texNumber(value) {
    const [mantissa, exponent] = format(value).split('e');
    return exponent === undefined ? mantissa : mantissa + '\\times 10^{' + Number(exponent) + '}';
}

export function analyzeLp2D(model) {
    const boundaries = [];
    const halfPlanes = [];
    let infeasible = model.infeasible;

    function add([a, b], sense, rhs, domainIndex) {
        const length = Math.hypot(a, b);
        if (!length) {
            infeasible ||= sense === 0 ? rhs < 0 : sense === 1 ? rhs > 0 : rhs !== 0;
            return;
        }
        const normal = [a / length, b / length];
        const limit = rhs / length;
        boundaries.push({ normal, limit, coefficients: [a, b], rhs, domainIndex });
        if (sense !== 1) halfPlanes.push({ normal, limit });
        if (sense !== 0) halfPlanes.push({ normal: normal.map(value => -value), limit: -limit });
    }

    model.matrix.forEach((row, index) => add(row, model.senses[index], model.rhs[index]));
    const constraintCount = boundaries.length;
    model.signs.forEach((type, index) => {
        const axis = index === 0 ? [1, 0] : [0, 1];
        if (type === 0 || type === 3) add(axis, 1, 0, index);
        if (type === 1) add(axis, 0, 0, index);
        if (type === 3) add(axis, 0, 1, index);
    });

    const feasible = ([x, y]) => Number.isFinite(x) && Number.isFinite(y) && halfPlanes.every(({ normal: [a, b], limit }) => {
        const first = a * x;
        const second = b * y;
        return first + second - limit <= tolerance * Math.max(Math.abs(first), Math.abs(second), Math.abs(limit));
    });
    const vertices = [];
    const samples = [];
    if (!infeasible) {
        if (feasible([0, 0])) samples.push([0, 0]);
        boundaries.forEach(({ normal: [a, b], limit }, index) => {
            const projection = [a * limit, b * limit];
            if (feasible(projection)) samples.push(projection);
            for (let previous = 0; previous < index; previous++) {
                const { normal: [c, d], limit: other } = boundaries[previous];
                const determinant = a * d - b * c;
                if (Math.abs(determinant) <= Number.EPSILON * 8) continue;
                const point = [(limit * d - b * other) / determinant, (a * other - limit * c) / determinant];
                if (feasible(point)) vertices.push(point);
            }
        });
    }

    const points = [...vertices, ...samples];
    const geometry = { boundaries, constraintCount, halfPlanes, vertices, points };
    if (!points.length) return { ...geometry, status: 'infeasible' };
    const direction = model.direction === 0 ? -1 : 1;
    const magnitude = Math.hypot(...model.objective);
    const gradient = magnitude ? model.objective.map(value => direction * value / magnitude) : [0, 0];
    // A linear objective is unbounded if it improves along a feasible ray.
    const rays = [gradient, ...boundaries.flatMap(({ normal: [a, b] }) => [[-b, a], [b, -a]])];
    const unbounded = rays.some(ray => dot(gradient, ray) > Number.EPSILON * 8 &&
        halfPlanes.every(({ normal }) => dot(normal, ray) <= Number.EPSILON * 8));
    if (unbounded) return { ...geometry, status: 'unbounded' };
    const optimum = points.reduce((best, point) => dot(gradient, point) > dot(gradient, best) ? point : best);
    return { ...geometry, status: 'optimal', optimum };
}

function clipPolygon(polygon, { normal, limit }) {
    const result = [];
    polygon.forEach((point, index) => {
        const previous = polygon[(index + polygon.length - 1) % polygon.length];
        const from = dot(normal, previous) - limit;
        const to = dot(normal, point) - limit;
        if ((from > 0) !== (to > 0)) {
            const fraction = from / (from - to);
            result.push(previous.map((value, axis) => value + fraction * (point[axis] - value)));
        }
        if (to <= 0) result.push(point);
    });
    return result;
}

// Mount an interactive plot from the numeric model returned by parseSimplexLp.
export function renderInteractiveLpGraph(container, model, { showVariableDomains = false } = {}) {
    const { boundaries, constraintCount, halfPlanes, vertices, points, status, optimum } = analyzeLp2D(model);
    const vars = model.variables ?? ['x₁', 'x₂'];
    const texVars = (model.variables ?? ['x_1', 'x_2']).map(texName);
    const objective = model.objective;
    const offset = model.offset ?? 0;
    const valueAt = point => dot(objective, point) + offset;
    const best = optimum && valueAt(optimum);
    const onlyOrigin = !points.some(point => point.some(Boolean));
    const extent = [0, 1].map(axis => {
        const values = [0, ...points.map(point => point[axis])];
        if (onlyOrigin) {
            for (const { normal, limit } of boundaries) {
                const intercept = limit / normal[axis];
                if (Number.isFinite(intercept)) values.push(intercept);
            }
        }
        const min = Math.min(...values);
        const max = Math.max(...values);
        const padding = (max - min) * .30;
        return padding ? [min - padding, max + padding] : [-10, 10];
    });
    const [[xmin, xmax], [ymin, ymax]] = extent;
    const corners = [[xmin, ymin], [xmax, ymin], [xmax, ymax], [xmin, ymax]];
    const region = status === 'infeasible' ? [] : halfPlanes.reduce(clipPolygon, corners);
    const left = 54, right = 660, top = 22, bottom = 329;
    const project = ([x, y]) => [
        left + (x - xmin) / (xmax - xmin) * (right - left),
        bottom - (y - ymin) / (ymax - ymin) * (bottom - top)
    ];
    const coord = point => '(' + point.map(format).join(', ') + ')';
    const element = (tag, attributes = {}, content) => {
        const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
        if (content !== undefined) node.textContent = content;
        return node;
    };
    const html = (tag, className, content) => {
        const node = document.createElement(tag);
        node.className = className;
        if (content !== undefined) node.textContent = content;
        return node;
    };
    const legend = html('ul', 'lp-legend');
    function key(label, color, className = 'lp-key') {
        const item = html('li', className, label);
        item.style.setProperty('--lp-key', color);
        legend.append(item);
    }
    const svg = element('svg', { viewBox: '0 0 680 365', role: 'img', 'aria-label': 'Linear program feasible region and objective line' });
    function line([x1, y1], [x2, y2], attrs = {}) {
        return element('line', { x1, y1, x2, y2, ...attrs });
    }
    function label(x, y, content, anchor = 'start') {
        svg.append(element('text', { x, y, 'text-anchor': anchor }, content));
    }
    function mathLabel(bounds, className, formula) {
        const annotation = element('foreignObject', { ...bounds, class: className });
        const text = html('span', 'lp-chart-formula', '\\(' + formula + '\\)');
        annotation.append(text);
        svg.append(annotation);
        return text;
    }
    function drawTicks([min, max], axis) {
        const rough = (max - min) / 7;
        const power = 10 ** Math.floor(Math.log10(rough));
        const step = ([1, 2, 5, 10].find(n => n * power >= rough) ?? 10) * power;
        for (let i = 0, first = Math.ceil(min / step); i < 10; i++) {
            const value = (first + i) * step;
            if (value > max) break;
            const [x, y] = project(axis === 0 ? [value, 0] : [0, value]);
            svg.append(axis === 0 ? line([x, top], [x, bottom], { class: 'lp-grid' }) :
                line([left, y], [right, y], { class: 'lp-grid' }));
            if (axis === 0) label(x, bottom + 18, format(value), 'middle');
            else label(left - 8, y + 4, format(value), 'end');
        }
    }
    drawTicks(extent[0], 0);
    drawTicks(extent[1], 1);
    const [axisX, axisY] = project([0, 0]);
    const titleWidth = 150;
    const titleGap = 5;
    const yTitleOnLeft = axisX + titleGap + titleWidth > right;
    svg.append(line([left, axisY], [right, axisY], { class: 'lp-axis' }),
        line([axisX, bottom], [axisX, top], { class: 'lp-axis' }));
    mathLabel({ x: right - titleWidth, y: axisY + titleGap, width: titleWidth, height: 20 },
        'lp-axis-title lp-axis-title-end', texVars[0]);
    mathLabel({ x: yTitleOnLeft ? axisX - titleGap - titleWidth : axisX + titleGap, y: top + 2,
        width: titleWidth, height: 20 },
        yTitleOnLeft ? 'lp-axis-title lp-axis-title-end' : 'lp-axis-title', texVars[1]);

    if (region.length) {
        svg.append(element('polygon', { points: region.map(point => project(point).join(',')).join(' '), class: 'lp-region' }));
        key('Feasible region', '#5686de');
    }
    function setLine(node, normal, limit) {
        const ends = [];
        corners.forEach((point, index) => {
            const next = corners[(index + 1) % corners.length];
            const start = dot(normal, point);
            const end = dot(normal, next);
            if (start === end || limit < Math.min(start, end) || limit > Math.max(start, end)) return;
            const t = (limit - start) / (end - start);
            ends.push(point.map((value, axis) => value + t * (next[axis] - value)));
        });
        node.toggleAttribute('hidden', ends.length < 2);
        if (ends.length < 2) return;
        const [x1, y1] = project(ends[0]);
        const [x2, y2] = project(ends.find(point => point.some((v, i) => v !== ends[0][i])) ?? ends[0]);
        for (const [name, value] of Object.entries({ x1, y1, x2, y2 })) node.setAttribute(name, value);
        return [[x1, y1], [x2, y2]];
    }
    const annotations = [];
    const domainColor = index => colors[(constraintCount + index) % colors.length];
    const shownBoundaries = showVariableDomains ? boundaries : boundaries.slice(0, constraintCount);
    shownBoundaries.forEach(({ normal, limit, coefficients, rhs, domainIndex }, index) => {
        const color = domainIndex === undefined ? colors[index % colors.length] : domainColor(domainIndex);
        const boundary = line([0, 0], [0, 0], { stroke: color, class: 'lp-boundary' });
        const plain = equation(coefficients, rhs, vars);
        const tex = equation(coefficients, rhs, texVars, texNumber);
        boundary.append(element('title', {}, plain));
        const segment = setLine(boundary, normal, limit);
        if (segment) annotations.push({ segment, plain, tex, color });
        svg.append(boundary);
        if (domainIndex === undefined) {
            key('\\(' + tex + '\\)', color);
        }
    });
    if (showVariableDomains) {
        model.signs.forEach((type, index) => {
            const variable = texVars[index];
            const domain = [
                variable + ' \\ge 0',
                variable + ' \\le 0',
                variable + ' \\in \\mathbb{R}',
                variable + ' \\in \\{0,1\\}',
                variable + ' \\in \\mathbb{Z}'
            ][type];
            const hasBoundary = type === 0 || type === 1 || type === 3;
            const qualifier = type === 3 ? ' (plotted as \\(0 \\le ' + variable + ' \\le 1\\))' : '';
            key('\\(' + domain + '\\)' + qualifier, domainColor(index), hasBoundary ? 'lp-key' : '');
        });
    }
    const target = line([0, 0], [0, 0], { class: 'lp-objective' });
    const hit = line([0, 0], [0, 0], { class: 'lp-objective-hit' });
    const movable = objective.some(Boolean);
    if (movable) {
        svg.append(target, hit);
        key('Objective line', '#c45216', 'lp-key lp-key-dashed');
    }
    const marked = new Set();
    const occupied = [];
    for (const point of [...vertices, ...(optimum ? [optimum] : [])]) {
        const [cx, cy] = project(point);
        const location = coord(point);
        if (marked.has(location)) continue;
        marked.add(location);
        const optimal = optimum && location === coord(optimum);
        const marker = element('circle', { cx, cy, r: optimal ? 6 : 4, class: optimal ? 'lp-optimum' : 'lp-vertex' });
        marker.append(element('title', {}, location));
        svg.append(marker);
        occupied.push({ x: cx - 8, y: cy - 8, width: 16, height: 16 });
        if (marked.size <= 16 || optimal) {
            const nearRight = cx > right - 74;
            const x = cx + (nearRight ? -8 : 8);
            const y = cy + (cy < top + 16 ? 16 : -8);
            label(x, y, location, nearRight ? 'end' : 'start');
            const width = location.length * 7;
            occupied.push({ x: nearRight ? x - width : x, y: y - 13, width, height: 16 });
        }
    }
    for (const { segment: [[x1, y1], [x2, y2]], plain, tex, color } of annotations) {
        const width = Math.min(right - left, plain.length * 8 + 18);
        const height = 24;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const magnitude = Math.hypot(dx, dy);
        if (!magnitude) continue;
        const nx = -dy / magnitude;
        const ny = dx / magnitude;
        const distance = 7 + Math.abs(nx) * width / 2 + Math.abs(ny) * height / 2;
        // Try both sides and several positions along the line before using a crowded spot.
        const choices = [0.64, 0.36, 0.5, 0.22, 0.78, 0.12, 0.88].flatMap(t => [1, -1].map(side => ({
            x: Math.max(left, Math.min(right - width, x1 + t * dx + side * distance * nx - width / 2)),
            y: Math.max(top, Math.min(bottom - height, y1 + t * dy + side * distance * ny - height / 2)),
            width, height
        })));
        const placement = choices.find(box => occupied.every(other =>
            box.x + box.width + 3 <= other.x || other.x + other.width + 3 <= box.x ||
            box.y + box.height + 3 <= other.y || other.y + other.height + 3 <= box.y)) ?? choices[0];
        occupied.push(placement);
        const formula = mathLabel(placement, 'lp-constraint-label', tex);
        formula.style.color = color;
    }
    const summary = html('div', 'lp-summary');
    const current = html('output', 'lp-current');
    const result = status === 'optimal' ? 'Optimal ' + coord(optimum) + ' · ' +
        (model.direction === 0 ? 'Minimum' : 'Maximum') + ' Z = ' + format(best) :
        status === 'unbounded' ? 'Unbounded objective' : 'No feasible solution';
    summary.append(current, html('strong', '', result));
    const controls = html('div', 'lp-controls');
    const slider = html('input', 'lp-slider');
    slider.type = 'range';
    slider.step = 'any';
    slider.setAttribute('aria-label', 'Objective value');
    const levels = corners.map(valueAt);
    slider.min = Math.min(...levels);
    slider.max = Math.max(...levels);
    const initial = best ?? (Number(slider.min) + Number(slider.max)) / 2;
    function update(value) {
        slider.value = value;
        const level = Number(slider.value);
        current.textContent = 'Current Z = ' + format(level);
        if (movable) {
            setLine(target, objective, level - offset);
            setLine(hit, objective, level - offset);
        }
    }
    slider.addEventListener('input', () => update(slider.value));
    function action(text, value) {
        const button = html('button', '', text);
        button.type = 'button';
        button.addEventListener('click', () => update(value));
        return button;
    }
    controls.append(slider);
    if (optimum) controls.append(action('Jump to optimum', best));
    controls.append(action('Reset line', initial));

    let drag;
    function pointerValue(event) {
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
        return valueAt([
            xmin + (point.x - left) / (right - left) * (xmax - xmin),
            ymin + (bottom - point.y) / (bottom - top) * (ymax - ymin)
        ]);
    }
    hit.addEventListener('pointerdown', event => {
        if (event.button !== 0 || drag) return;
        hit.setPointerCapture(event.pointerId);
        drag = { id: event.pointerId, offset: Number(slider.value) - pointerValue(event) };
    });
    hit.addEventListener('pointermove', event => {
        if (drag?.id === event.pointerId) update(pointerValue(event) + drag.offset);
    });
    hit.addEventListener('lostpointercapture', () => { drag = undefined; });
    update(movable ? initial : offset);
    container.append(legend, svg, summary);
    if (movable) container.append(controls);
}
