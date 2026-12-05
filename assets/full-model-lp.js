// Capital letters can be concrete labels (r_B); lowercase indices (r_i) may be symbolic.
const subscript = '(?:[0-9]+|[A-Z][0-9]*)';
const variable = '[A-Za-z][0-9]*(?:_' + subscript + ')*';
const bracedSubscript = new RegExp('_\\{\\s*(' + subscript + '(?:\\s*,\\s*' + subscript + ')*)\\s*\\}', 'g');
const number = '(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const variablePattern = new RegExp('^' + variable + '$');
const linearTerm = new RegExp('([+-])(?:(' + number + ')(\\*?)(' + variable + ')?|(' + variable + '))', 'y');

function unsupported() {
    throw new Error('Unsupported Full model notation');
}

function readExpression(expression) {
    const terms = new Map();
    let constant = 0;
    if (!expression || !/^[+-]/.test(expression)) expression = '+' + expression;

    let position = 0;
    while (position < expression.length) {
        linearTerm.lastIndex = position;
        const match = linearTerm.exec(expression);
        if (!match) unsupported();
        const [, sign, magnitude, multiplication, namedTerm, implicitTerm] = match;
        const name = namedTerm || implicitTerm;
        if (multiplication && !name) unsupported();
        const coefficient = (sign === '-' ? -1 : 1) * (magnitude === undefined ? 1 : Number(magnitude));
        if (!Number.isFinite(coefficient)) unsupported();
        if (name) terms.set(name, (terms.get(name) ?? 0) + coefficient);
        else constant += coefficient;
        position = linearTerm.lastIndex;
    }
    if (!Number.isFinite(constant) || [...terms.values()].some(value => !Number.isFinite(value))) unsupported();
    return { terms, constant };
}

function writeExpression(terms, constant, zeroVariable) {
    const pieces = [];
    for (const [name, coefficient] of terms) {
        if (coefficient) pieces.push([coefficient, ' ' + name]);
    }
    if (constant) pieces.push([constant, '']);
    if (!pieces.length) return '0 ' + zeroVariable;
    return pieces.map(([value, suffix], index) =>
        (value < 0 ? '- ' : index ? '+ ' : '') + Math.abs(value) + suffix).join(' ');
}

function normalizeRow(row) {
    return row
        .replaceAll('&', '')
        .replace(/\\(?:quad|qquad|displaystyle|textstyle)(?![A-Za-z])|\\[,;!: ]|~/g, ' ')
        .replace(/\\(?:notag|nonumber)(?![A-Za-z])/g, '')
        .replace(/\\(?:left|right)(?![A-Za-z])/g, '')
        .replace(/^\s*\\(?:text|mathrm|operatorname)\s*\{\s*(max|min)(?:imize)?\s*:?\s*\}/i,
            (_, direction) => '\\' + direction.toLowerCase() + ' ')
        .replace(/^\s*\\(?:text|mathrm|operatorname)\s*\{\s*(?:s\.?\s*t\.?|subject\s+to|约束条件|约束)\s*[:：]?\s*\}\s*[:：]?/i, '')
        .replace(/^\s*(?:s\.t\.|subject\s+to)\s*:?/i, '')
        .replace(/\\(?:leqslant|leq|le)(?![A-Za-z])|≤/g, '<=')
        .replace(/\\(?:geqslant|geq|ge)(?![A-Za-z])|≥/g, '>=')
        .replace(/\\(?:cdot|times)(?![A-Za-z])|·|×/g, '*')
        .replace(/\\(?:ldots|cdots|dots)(?![A-Za-z])|\.\.\./g, '…')
        .replace(/\\in(?![A-Za-z])/g, '∈')
        .replace(/\\mathbb\s*\{\s*([RZ])\s*\}|\\mathbb\s+([RZ])\b/g, (_, braced, bare) => braced || bare)
        .replace(/\\([{}])/g, '$1')
        .replace(bracedSubscript, (_, index) => '_' + index.replace(/\s/g, '').replaceAll(',', '_'))
        .replace(/_\{\s*(?:\+|>=\s*0)\s*\}/g, '_+')
        .replace(/\s/g, '')
        .replace(/−/g, '-')
        .replace(/[.,;]$/, '');
}

function finiteRange(first, last) {
    const start = Number(first);
    const end = Number(last);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start || end - start > 1000) unsupported();
    return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

function expandIndexedExpression(body, symbol, first, last) {
    const indexPattern = new RegExp('_(?:\\{' + symbol + '([+-]\\d+)?\\}|' + symbol + '(?![A-Za-z0-9]))', 'g');
    if (!body.match(indexPattern)) unsupported();
    return finiteRange(first, last).map(index => body.replace(indexPattern, (_, offset) => {
        const shift = Number(offset ?? 0);
        const expandedIndex = index + shift;
        if (!Number.isSafeInteger(shift) || !Number.isSafeInteger(expandedIndex) || expandedIndex < 0) unsupported();
        return '_' + expandedIndex;
    }));
}

function expandIndexedRow(row) {
    const range = row.match(/^(.+?)[,;]?(?:\\forall)?([a-z])(?:=([0-9]+),…,([0-9]+)|∈\{([0-9]+),…,([0-9]+)\})$/);
    if (!range) return [row];
    const [, body, symbol, first, last, setFirst, setLast] = range;
    return expandIndexedExpression(body, symbol, first ?? setFirst, last ?? setLast);
}

function readObjective(expression) {
    const sum = expression.match(/^\\sum_\{([a-z])=([0-9]+)\}\^(?:\{([0-9]+)\}|([0-9]+))\((.+)\)$/);
    if (!sum) return readExpression(expression);

    const [, symbol, first, bracedLast, last, body] = sum;
    const expanded = expandIndexedExpression(body, symbol, first, bracedLast ?? last);
    return readExpression(expanded.map(term => /^[+-]/.test(term) ? term : '+' + term).join(''));
}

function splitClauses(row) {
    const clauses = [];
    let group = [];
    for (const piece of row.split(/,(?![^{}]*\})/)) {
        group.push(piece);
        if (/[=∈]/.test(piece)) {
            clauses.push(group.join(','));
            group = [];
        }
    }
    if (group.length) unsupported();
    return clauses;
}

function readVariableList(expression) {
    const expanded = expression.replace(
        /(^|,)([A-Za-z][0-9]*(?:_[A-Z][0-9]*|_[0-9]+)*)_(0|[1-9][0-9]*),…,\2_(0|[1-9][0-9]*)(?=,|$)/g,
        (_, separator, prefix, first, last) => {
            return separator + finiteRange(first, last).map(index => prefix + '_' + index).join(',');
        }
    );
    const names = expanded.split(',');
    if (!names.every(name => variablePattern.test(name))) unsupported();
    return names;
}

function readRelations(row) {
    const parts = row.split(/(<=|>=|=)/);
    if (parts.length < 3) unsupported();
    const relations = [];
    for (let index = 1; index < parts.length; index += 2) {
        const leftExpression = parts[index - 1];
        const grouped = leftExpression.includes(',');
        if (grouped && parts.length !== 3) unsupported();
        const left = grouped ? readVariableList(leftExpression) : [leftExpression];
        for (const expression of left) {
            relations.push([readExpression(expression), parts[index], readExpression(parts[index + 1])]);
        }
    }
    return relations;
}

function convertAlignedModel(tex) {
    const rows = tex.split(/\\\\(?:\[[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:pt|em|ex|mm|cm|in)\])?/)
        .map(normalizeRow).filter(Boolean);
    const objectiveRow = rows.shift()?.match(/^\\?(max|min)(?:[A-Za-z](?:_[0-9]+)*=)?(.+)$/);
    if (!objectiveRow) unsupported();
    const objective = readObjective(objectiveRow[2]);
    const names = new Set(objective.terms.keys());
    const knownDomains = new Set();
    const integers = new Set();
    const binaries = new Set();
    const constraints = [];

    for (const row of rows.flatMap(expandIndexedRow).flatMap(splitClauses)) {
        const domain = row.match(/^(.+)∈(R|Z|R_\+|Z_\+|\{0,1\})$/);
        if (domain) {
            for (const name of readVariableList(domain[1])) {
                names.add(name);
                knownDomains.add(name);
                if (domain[2].startsWith('Z')) integers.add(name);
                if (domain[2] === '{0,1}') binaries.add(name);
                if (domain[2].endsWith('_+')) constraints.push([new Map([[name, 1]]), '>=', 0]);
            }
            continue;
        }

        for (const [left, relation, right] of readRelations(row)) {
            const terms = new Map(left.terms);
            for (const [name, coefficient] of right.terms) {
                terms.set(name, (terms.get(name) ?? 0) - coefficient);
            }
            for (const [name, coefficient] of terms) {
                if (!Number.isFinite(coefficient)) unsupported();
                names.add(name);
            }
            // A single-variable bound also declares the variable's numeric domain.
            if (terms.size === 1) knownDomains.add(terms.keys().next().value);
            const rhs = right.constant - left.constant;
            if (!Number.isFinite(rhs)) unsupported();
            constraints.push([terms, relation, rhs]);
        }
    }

    if (!names.size || [...names].some(name => !knownDomains.has(name))) unsupported();
    const firstName = names.values().next().value;
    const bounds = [...names].filter(name => !binaries.has(name)).map(name => ' ' + name + ' free');
    const generals = [...integers].filter(name => !binaries.has(name));
    return [
        objectiveRow[1] === 'max' ? 'Maximize' : 'Minimize',
        ' obj: ' + writeExpression(objective.terms, objective.constant, firstName),
        'Subject To',
        ...constraints.map(([terms, relation, rhs], index) =>
            ' lp_row_' + (index + 1) + ': ' + writeExpression(terms, 0, firstName) + ' ' + relation + ' ' + rhs),
        ...(bounds.length ? ['Bounds', ...bounds] : []),
        ...(generals.length ? ['Generals', ' ' + generals.join(' ')] : []),
        ...(binaries.size ? ['Binaries', ' ' + [...binaries].join(' ')] : []),
        'End'
    ].join('\n');
}

export function findLastModelDisplay(reply) {
    const displays = [...reply.matchAll(/\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$|\\begin\{(align(?:ed(?:at)?|at)?\*?|array|equation\*?|gather\*?)\}[\s\S]*?\\end\{\3\}/g)];
    return displays[displays.length - 1];
}

export function fullModelToLp(reply) {
    const final = findLastModelDisplay(reply);
    if (!final) return null;
    // A plain-text closing sentence can follow the final formulation.
    const trailing = reply.slice(final.index + final[0].length);
    if (/\\[()[\]]|\$/.test(trailing)) return null;
    try {
        return convertAlignedModel(unwrapModelRows(final[1] ?? final[2] ?? final[0]));
    } catch {
        return null;
    }
}

function unwrapModelRows(tex) {
    const body = tex.trim();
    const environment = body.match(/^\\begin\{([a-z]+\*?)\}([\s\S]*?)\\end\{\1\}$/);
    if (!environment) return body;

    const [, name, contents] = environment;
    if (/^(?:equation|gather)\*?$/.test(name)) {
        const nested = contents.trim();
        // Unwrap a single outer equation, keeping its entire inner formulation.
        if (nested.startsWith('\\begin{')) return unwrapModelRows(nested);
        return nested;
    }
    if (/^(?:aligned|align\*?|gathered|split)$/.test(name)) return contents;
    const preamble = name === 'array' ? /^\s*\{(?:[lcr\s]|@\{\s*\})+\}/
        : /^(?:alignedat|alignat\*?)$/.test(name) ? /^\s*\{\s*[1-9]\d*\s*\}/ : null;
    const options = preamble?.exec(contents);
    if (!options) unsupported();
    return contents.slice(options[0].length);
}
