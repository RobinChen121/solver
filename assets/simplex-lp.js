const identifier = '[A-Za-z_][A-Za-z0-9_.]*';
const identifierPattern = new RegExp('^' + identifier + '$');
const number = '(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?';
const term = new RegExp('\\s*([+-]?)\\s*(?:(' + number + ')(?:\\s*(' + identifier + '))?|(' + identifier + '))', 'y');
const relation = new RegExp('^(.*?)\\s*(<=|>=|=|<|>)\\s*([+-]?\\s*' + number + ')$');
const label = new RegExp('^' + identifier + '\\s*:\\s*');
const bound = '[+-]?\\s*(?:' + number + '|inf(?:inity)?)';
const freeBound = new RegExp('^(' + identifier + ')\\s+free$', 'i');
const rangedBound = new RegExp('^(' + bound + ')\\s*<=\\s*(' + identifier + ')\\s*<=\\s*(' + bound + ')$', 'i');
const rightBound = new RegExp('^(' + identifier + ')\\s*(<=|>=|=|<|>)\\s*(' + bound + ')$', 'i');
const leftBound = new RegExp('^(' + bound + ')\\s*(<=|>=|<|>)\\s*(' + identifier + ')$', 'i');
const senseCode = { '<=': 0, '<': 0, '>=': 1, '>': 1, '=': 2 };

function unsupported() {
    throw new SyntaxError('Unsupported continuous LP syntax');
}

function finiteNumber(text) {
    const value = Number(text.replace(/\s/g, ''));
    if (!Number.isFinite(value)) unsupported();
    return value;
}

function readLinear(text) {
    const coefficients = new Map();
    let constant = 0;
    let position = 0;
    if (!text) unsupported();
    while (position < text.length) {
        term.lastIndex = position;
        const match = term.exec(text);
        if (!match || (position && !match[1])) unsupported();
        const [, sign, magnitude, scaledName, bareName] = match;
        const coefficient = (sign === '-' ? -1 : 1) * (magnitude === undefined ? 1 : finiteNumber(magnitude));
        const name = scaledName ?? bareName;
        if (name) coefficients.set(name, (coefficients.get(name) ?? 0) + coefficient);
        else constant += coefficient;
        position = term.lastIndex;
    }
    if (!Number.isFinite(constant) || [...coefficients.values()].some(value => !Number.isFinite(value))) unsupported();
    return { coefficients, constant };
}

function readBoundValue(text) {
    if (/inf/i.test(text)) return text.startsWith('-') ? -Infinity : Infinity;
    return finiteNumber(text);
}

function readBound(line) {
    const free = freeBound.exec(line);
    if (free) return [free[1], -Infinity, Infinity];
    const range = rangedBound.exec(line);
    if (range) return [range[2], readBoundValue(range[1]), readBoundValue(range[3])];
    const right = rightBound.exec(line);
    if (right) {
        const value = readBoundValue(right[3]);
        const sense = senseCode[right[2]];
        return [right[1], sense !== 0 ? value : undefined, sense !== 1 ? value : undefined];
    }
    const left = leftBound.exec(line);
    if (!left) unsupported();
    const value = readBoundValue(left[1]);
    return senseCode[left[2]] === 0 ? [left[3], value, undefined] : [left[3], undefined, value];
}

function parse(lp, allowDiscrete) {
    const lines = lp.replace(/\\[^\r\n]*/g, '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const direction = lines.shift()?.match(/^(max(?:imize|imum)?|min(?:imize|imum)?)(?:\s+(.*))?$/i);
    if (!direction || !/^end$/i.test(lines.pop())) unsupported();
    const constraintStart = lines.findIndex(line => /^(?:subject\s+to|such\s+that|s\.?t\.?)$/i.test(line));
    if (constraintStart < 0) unsupported();
    const objective = readLinear([direction[2], ...lines.splice(0, constraintStart)].join(' ').trim().replace(label, ''));
    lines.shift();

    const names = new Set(objective.coefficients.keys());
    const rows = [];
    const bounds = new Map();
    const binary = new Set();
    let discrete = false;
    let section = 'constraints';
    let pending = '';
    for (const line of lines) {
        if (/^(?:semi(?:-?continuous)?|sos)(?:$|\s)/i.test(line)) unsupported();
        const integerSection = /^(bin(?:ary|aries)?|gen(?:erals?)?|int(?:egers?)?)(?:\s+(.*))?$/i.exec(line);
        if (integerSection) {
            if (!allowDiscrete || pending) unsupported();
            section = /^bin/i.test(integerSection[1]) ? 'binary' : 'integer';
            discrete = true;
        }
        if (/^bounds?$/i.test(line)) {
            if (pending || section !== 'constraints') unsupported();
            section = 'bounds';
            continue;
        }
        if (section === 'binary' || section === 'integer') {
            const declarations = (integerSection ? integerSection[2] ?? '' : line).split(/\s+/).filter(Boolean);
            for (const name of declarations) {
                if (!identifierPattern.test(name)) unsupported();
                names.add(name);
                if (section === 'binary') binary.add(name);
            }
            continue;
        }
        if (section === 'bounds') {
            const [name, lower, upper] = readBound(line);
            const previous = bounds.get(name) ?? [];
            if ((lower !== undefined && previous[0] !== undefined) ||
                (upper !== undefined && previous[1] !== undefined)) unsupported();
            bounds.set(name, [lower ?? previous[0], upper ?? previous[1]]);
            names.add(name);
            continue;
        }
        pending = [pending, line].join(' ').trim();
        const row = relation.exec(pending.replace(label, ''));
        if (!row) continue;
        const left = readLinear(row[1].trim());
        const rhs = finiteNumber(row[3]) - left.constant;
        if (!Number.isFinite(rhs)) unsupported();
        rows.push([left.coefficients, senseCode[row[2]], rhs]);
        for (const name of left.coefficients.keys()) names.add(name);
        pending = '';
    }
    if (pending || !names.size) unsupported();

    const variables = [...names];
    const signs = variables.map(name => {
        let [lower, upper = Infinity] = bounds.get(name) ?? [];
        lower ??= upper < 0 ? -Infinity : 0;
        if (binary.has(name)) {
            lower = Math.max(lower, 0);
            upper = Math.min(upper, 1);
        }
        if (lower === Infinity || upper === -Infinity) unsupported();
        if (lower > upper) rows.push([new Map(), 0, -1]);
        if (lower === 0 && upper === Infinity) return 0;
        if (lower === -Infinity && upper === 0) return 1;
        if (lower === upper) rows.push([new Map([[name, 1]]), 2, lower]);
        else {
            if (Number.isFinite(lower)) rows.push([new Map([[name, 1]]), 1, lower]);
            if (Number.isFinite(upper)) rows.push([new Map([[name, 1]]), 0, upper]);
        }
        return 2;
    });
    const constraints = rows.filter(([terms]) => [...terms.values()].some(value => value !== 0));
    const infeasible = rows.some(([terms, sense, rhs]) =>
        [...terms.values()].every(value => value === 0) && (sense === 0 ? rhs < 0 : sense === 1 ? rhs > 0 : rhs !== 0));
    return {
        variables, signs, infeasible, discrete,
        direction: /^max/i.test(direction[1]) ? 1 : 0,
        objective: variables.map(name => objective.coefficients.get(name) ?? 0),
        offset: objective.constant,
        matrix: constraints.map(([coefficients]) => variables.map(name => coefficients.get(name) ?? 0)),
        senses: constraints.map(([, sense]) => sense),
        rhs: constraints.map(([, , value]) => value)
    };
}

export function parseSimplexLp(lp, { allowDiscrete = false } = {}) {
    try {
        return parse(lp, allowDiscrete);
    } catch (error) {
        if (error instanceof SyntaxError) return null;
        throw error;
    }
}
