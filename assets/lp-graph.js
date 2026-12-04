function graphNumber(value) {
    const [mantissa, exponent] = String(value).split('e');
    return exponent === undefined ? mantissa : mantissa + '\\cdot 10^{' + Number(exponent) + '}';
}

function linearLatex([x = 0, y = 0], constant = 0) {
    const terms = [[x, 'x'], [y, 'y'], [constant, '']].filter(([value]) => value !== 0);
    return terms.map(([value, suffix], index) => {
        const sign = value < 0 ? '-' : index ? '+' : '';
        const coefficient = suffix && Math.abs(value) === 1 ? '' : graphNumber(Math.abs(value));
        return sign + coefficient + suffix;
    }).join('') || '0';
}

function mathBounds(matrix, rhs) {
    const limits = [0, 1].map(column => {
        const intercepts = matrix.map((row, index) => rhs[index] / row[column]).filter(Number.isFinite);
        const lower = Math.min(0, ...intercepts);
        const upper = Math.max(0, ...intercepts);
        if (lower === upper) return [-10, 10];
        const padding = (upper - lower) * .2;
        if (!Number.isFinite(padding)) return [-10, 10];
        return [lower - padding, upper + padding];
    });
    return { left: limits[0][0], right: limits[0][1], bottom: limits[1][0], top: limits[1][1] };
}

// Used by both the manual solver and the AI chat.
export function drawLpGraph(calculator, model, { fit = false, axisLabels = model.variables ?? ['x', 'y'] } = {}) {
    const { matrix, senses, rhs, signs, objective, offset = 0 } = model;
    calculator.updateSettings({
        invertedColors: document.documentElement.getAttribute('data-theme') === 'dark',
        xAxisLabel: axisLabels[0],
        yAxisLabel: axisLabels[1]
    });
    for (const { id } of calculator.getExpressions()) calculator.removeExpression({ id });

    const residuals = [];
    const expressions = [];
    matrix.forEach((row, index) => {
        if (row.every(value => value === 0)) {
            const value = rhs[index];
            if (senses[index] === 0 ? value < 0 : senses[index] === 1 ? value > 0 : value !== 0) {
                residuals.push('1');
            }
            return;
        }
        expressions.push({ id: 'constraint-' + index, latex: linearLatex(row) + '=' + graphNumber(rhs[index]) });
        if (senses[index] !== 1) residuals.push(linearLatex(row, -rhs[index]));
        if (senses[index] !== 0) residuals.push(linearLatex(row.map(value => -value), rhs[index]));
    });
    signs.forEach((sign, index) => {
        if (sign === 0 || sign === 1) residuals.push((sign === 0 ? '-' : '') + (index === 0 ? 'x' : 'y'));
    });
    const region = model.infeasible ? '1' : residuals.length > 1 ? '\\max(' + residuals.join(',') + ')' : residuals[0];
    if (region) expressions.push({ id: 'feasible-region', latex: region + '\\leq 0' });

    const viewport = fit ? mathBounds(matrix, rhs) : null;
    if (objective.some(value => value !== 0)) {
        const level = { id: 'objective-level', latex: 'c=' + graphNumber(offset) };
        if (viewport) {
            const [a = 0, b = 0] = objective;
            const levels = [viewport.left, viewport.right].flatMap(x =>
                [viewport.bottom, viewport.top].map(y => a * x + b * y + offset));
            if (levels.every(Number.isFinite)) {
                level.sliderBounds = { min: graphNumber(Math.min(...levels, offset)), max: graphNumber(Math.max(...levels, offset)) };
            }
        }
        expressions.push(level, {
            id: 'objective',
            latex: linearLatex(objective, offset) + '=c',
            lineStyle: Desmos.Styles.DASHED
        });
    }
    calculator.setExpressions(expressions);
    if (viewport) calculator.setMathBounds(viewport);
}
