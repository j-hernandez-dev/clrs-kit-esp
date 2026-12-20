/**
 * Oráculo del banco, no del analizador. Sólo recibe árboles de notación y
 * relaciones de tamaño declaradas. No consulta el motor, el programa, las
 * mediciones ni las clasificaciones históricas.
 */
class Unproven extends Error {}

function requireProof(condition, reason) {
    if (!condition) {
        throw new Unproven(reason);
    }
}

// Las cifras de la notación son decimales exactos, incluso si dos de ellas
// quedarían redondeadas al mismo Number. Se limita el trabajo, no la precisión.
const ZERO = { num: 0n, den: 1n };
const ONE = { num: 1n, den: 1n };
const HALF = { num: 1n, den: 2n };
const MINUS_ONE = { num: -1n, den: 1n };
const LIMIT = 1n << 4096n;

function rational(num, den = 1n) {
    requireProof(den !== 0n, "division-by-zero");
    if (den < 0n) {
        return rational(-num, -den);
    }
    requireProof(num > -LIMIT && num < LIMIT && den < LIMIT, "arithmetic-limit");
    let a = num < 0n ? -num : num;
    let b = den;
    while (b !== 0n) {
        [a, b] = [b, a % b];
    }
    return { num: num / a, den: den / a };
}

function decimal(text) {
    requireProof(text.length <= 256, "arithmetic-limit");
    const [whole, fraction = ""] = text.split(".");
    return rational(BigInt(whole + fraction), 10n ** BigInt(fraction.length));
}

const plus = (a, b) => rational(a.num * b.den + b.num * a.den, a.den * b.den);
const times = (a, b) => rational(a.num * b.num, a.den * b.den);
const inverse = a => rational(a.den, a.num);
function compare(a, b) {
    const diff = a.num * b.den - b.num * a.den;
    return diff < 0n ? -1 : diff > 0n ? 1 : 0;
}

function raiseBase(base, exponent) {
    if (compare(base, ONE) === 0) {
        return ONE;
    }
    requireProof(exponent.den === 1n, "fractional-exponential");
    const power = exponent.num;
    requireProof(power >= -1024n && power <= 1024n, "arithmetic-limit");
    if (power < 0n) {
        return raiseBase(inverse(base), times(exponent, MINUS_ONE));
    }
    return rational(base.num ** power, base.den ** power);
}

// Forma afín exacta: el nombre vacío corresponde al término independiente.
// Se cancelan los índices ANTES de suprimir constantes: (q-p)+(r-q) = r-p.
function combine(left, right, factor) {
    const result = new Map(left);
    for (const [key, value] of right) {
        const coefficient = plus(result.get(key) ?? ZERO, times(value, factor));
        if (coefficient.num === 0n) {
            result.delete(key);
        } else {
            result.set(key, coefficient);
        }
    }
    return result;
}

function constant(form) {
    if (form == null || form.size > 1 || (form.size === 1 && !form.has(""))) {
        return null;
    }
    return form.get("") ?? ZERO;
}

function affineForms(bindings) {
    const cache = new Map();
    const resolving = new Set();

    function linear(node) {
        if (cache.has(node)) {
            return cache.get(node);
        }
        requireProof(cache.size < 2048 && resolving.size < 128, "expression-limit");
        requireProof(!resolving.has(node), "cyclic-definition");
        resolving.add(node);
        const result = compute(node);
        resolving.delete(node);
        cache.set(node, result);
        return result;
    }

    function compute(node) {
        if (node.kind === "number") {
            const value = decimal(node.raw);
            return value.num === 0n ? new Map() : new Map([["", value]]);
        }
        if (node.kind === "variable") {
            if (!bindings.has(node.name)) {
                return new Map([[node.name, ONE]]);
            }
            // Las medidas derivadas (p. ej. celdas = n²) no son afines.
            // Se expanden al normalizar, no al resolver coeficientes.
            return linear(bindings.get(node.name));
        }
        if (node.kind === "negate") {
            const child = linear(node.value);
            return child == null ? null : combine([], child, MINUS_ONE);
        }
        if (!node.left || !node.right) {
            return null;
        }
        const left = linear(node.left);
        const right = linear(node.right);
        if (!left || !right) {
            return null;
        }
        if (node.kind === "add" || node.kind === "subtract") {
            return combine(left, right, node.kind === "add" ? ONE : MINUS_ONE);
        }
        const a = constant(left);
        const b = constant(right);
        if (node.kind === "multiply" && a) {
            return combine([], right, a);
        }
        if (b) {
            return combine([], left, node.kind === "divide" ? inverse(b) : b);
        }
        return null;
    }
    return linear;
}

// Cada producto se factoriza por dimensión independiente x. Su escala es
// (x!)^f · b^x · x^p · log(x)^q · log(log(x))^r ...; basta comparar la
// primera coordenada desigual. Al multiplicar se multiplican las bases b.
const UNIT = [ZERO, ONE];
const LINEAR = [ZERO, ONE, ONE];

function compareScale(a = UNIT, b = UNIT) {
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
        const order = compare(a[i] ?? ZERO, b[i] ?? ZERO);
        if (order !== 0) {
            return order;
        }
    }
    return 0;
}

function product(a, b) {
    const result = new Map(a);
    for (const [name, scale] of b) {
        const prev = a.get(name) ?? UNIT;
        const merged = Array.from({ length: Math.max(prev.length, scale.length) }, (_, i) =>
            i === 1 ? times(prev[i], scale[i]) : plus(prev[i] ?? ZERO, scale[i] ?? ZERO)
        );
        result.set(name, merged);
    }
    return result;
}

function bounded(term, by) {
    for (const name of new Set([...term.keys(), ...by.keys()])) {
        if (compareScale(term.get(name), by.get(name)) > 0) {
            return false;
        }
    }
    return true;
}

// Una suma positiva finita equivale a su máximo. Conservar los términos
// cruzados, nunca colapsar una dimensión porque las muestras coincidan.
function maximal(terms) {
    let result = [];
    for (const term of terms) {
        if (!result.some(other => bounded(term, other))) {
            result = result.filter(other => !bounded(other, term));
            requireProof(result.length < 64, "term-limit");
            result.push(term);
        }
    }
    return result;
}

function covered(left, right) {
    return left.every(term => right.some(other => bounded(term, other)));
}

// Todos los tamaños crecen, aunque sea a ritmos distintos. Cada sumando
// de left debe ser o(otro) uniformemente, no sólo O(otro).
function negligible(left, right) {
    return left.every(term => right.some(other => bounded(term, other) && !bounded(other, term)));
}

// No basta con que falle covered: nm es O(n²+m²) sin ser O(n²) ni O(m²).
// Para negar O se necesita separación estricta o una dimensión que, creciendo
// con las demás fijas y suficientemente grandes, supere a todos los términos.
function exceeds(left, right) {
    if (negligible(right, left)) {
        return true;
    }
    const names = new Set([...left, ...right].flatMap(term => [...term.keys()]));
    for (const name of names) {
        if (left.some(term => right.every(other => compareScale(term.get(name), other.get(name)) > 0))) {
            return true;
        }
    }
    return false;
}

function power(terms, degree) {
    if (degree.num === 0n) {
        return [new Map()];
    }
    requireProof(terms.length === 1 || degree.num >= 0n, "inverse-of-sum");
    return terms.map(term => new Map(Array.from(term, ([name, scale]) => [
        name, scale.map((value, i) => i === 1 ? raiseBase(value, degree) : times(value, degree))
    ])));
}

function logarithm(terms) {
    requireProof(terms.length > 0, "log-of-zero");
    const result = [];
    for (const term of terms) {
        for (const [name, scale] of term) {
            const sign = compareScale(scale);
            requireProof(sign >= 0, "mixed-logarithm");
            if (sign === 0) {
                continue;
            }
            // log(x!) = Θ(x log x); log(b^x) = Θ(x). En las demás
            // escalas, el primer factor no nulo gana un nivel de log.
            let next = LINEAR;
            if (scale[0].num !== 0n) {
                next = [ZERO, ONE, ONE, ONE];
            } else if (compare(scale[1], ONE) === 0) {
                const index = scale.findIndex((value, i) => i >= 2 && value.num !== 0n);
                next = [...UNIT, ...Array(index - 1).fill(ZERO), ONE];
            }
            result.push(new Map([[name, next]]));
        }
    }
    return result.length ? maximal(result) : [new Map()];
}

function normalizer({ dimensions, bindings }) {
    const linear = affineForms(bindings);
    let remaining = 2048;
    const expanding = new Set();

    function dimension(name, scale = LINEAR) {
        requireProof(dimensions == null || dimensions.includes(name), "undeclared-dimension");
        return new Map([[name, scale]]);
    }

    function normalize(node, depth = 0) {
        remaining -= 1;
        requireProof(depth < 128 && remaining >= 0, "expression-limit");
        const recur = child => normalize(child, depth + 1);
        const form = linear(node);
        if (form) {
            const c = constant(form);
            if (c) {
                requireProof(c.num >= 0n, "negative-constant");
                return c.num === 0n ? [] : [new Map()];
            }
            const terms = [];
            for (const [name, coefficient] of form) {
                if (name !== "") {
                    requireProof(coefficient.num > 0n, "unknown-sign");
                    terms.push(dimension(name));
                }
            }
            return maximal(terms);
        }
        switch (node.kind) {
            case "variable": {
                requireProof(bindings.has(node.name), "undeclared-dimension");
                requireProof(!expanding.has(node.name), "cyclic-definition");
                expanding.add(node.name);
                try {
                    return recur(bindings.get(node.name));
                } finally {
                    expanding.delete(node.name);
                }
            }
            case "add":
                return maximal([...recur(node.left), ...recur(node.right)]);
            case "subtract": {
                const left = recur(node.left);
                requireProof(negligible(recur(node.right), left), "possible-cancellation");
                return left;
            }
            case "multiply":
            case "divide": {
                const left = recur(node.left);
                const right = recur(node.right);
                if (node.kind === "divide") {
                    requireProof(right.length > 0, "division-by-zero");
                }
                const factors = node.kind === "divide" ? power(right, MINUS_ONE) : right;
                return maximal(left.flatMap(a => factors.map(b => product(a, b))));
            }
            case "power": {
                const exponent = linear(node.exponent);
                const degree = constant(exponent);
                if (degree) {
                    const base = recur(node.base);
                    requireProof(base.length > 0 || degree.num > 0n, "undefined-power");
                    return power(base, degree);
                }
                const base = constant(linear(node.base));
                requireProof(base?.num > 0n && exponent != null, "unsupported-exponential");
                let term = new Map();
                for (const [name, coefficient] of exponent) {
                    if (name !== "") {
                        term = product(term, dimension(name, [ZERO, raiseBase(base, coefficient)]));
                    }
                }
                return [term];
            }
            case "factorial": {
                const argument = linear(node.value);
                requireProof(argument != null, "unsupported-factorial");
                const shift = argument.get("") ?? ZERO;
                requireProof(shift.den === 1n, "non-integer-factorial");
                const factors = [...argument].filter(([name]) => name !== "");
                if (factors.length === 0) {
                    requireProof(shift.num >= 0n, "negative-factorial");
                    return [new Map()];
                }
                const [[name, coefficient]] = factors;
                requireProof(factors.length === 1 && compare(coefficient, ONE) === 0, "unsupported-factorial");
                // (x+k)! = Θ(x! x^k) para k entero fijo, también negativo.
                return [dimension(name, [ONE, ONE, shift])];
            }
            case "log":
                requireProof(node.base > 1 && Number.isFinite(node.base), "invalid-log-base");
                return logarithm(recur(node.value));
            case "sqrt":
                return power(recur(node.value), HALF);
            case "call":
                return call(node, recur);
            default:
                throw new Unproven("unsupported-operation");
        }
    }
    // Certificado dual para mínimos de magnitudes positivas. No se usa el
    // clasificador: 1/min(A,B) = max(1/A,1/B), con racionales del oráculo.
    function reciprocal(node, depth = 0) {
        requireProof(depth < 128 && --remaining >= 0, "expression-limit");
        const invert = child => reciprocal(child, depth + 1);
        if (node.kind === "call" && node.name === "min") {
            return maximal(node.args.flatMap(invert));
        }
        if (node.kind === "multiply" || node.kind === "divide") {
            const a = invert(node.left);
            const b = node.kind === "divide" ? normalize(node.right, depth + 1) : invert(node.right);
            requireProof(b.length > 0, "division-by-zero");
            return maximal(a.flatMap(x => b.map(y => product(x, y))));
        }
        if (node.kind === "power") {
            const degree = constant(linear(node.exponent));
            if (degree?.num > 0n) return power(invert(node.base), degree);
            if (degree?.num < 0n) {
                const terms = normalize(node.base, depth + 1);
                requireProof(terms.length > 0, "division-by-zero");
                return power(terms, times(degree, MINUS_ONE));
            }
        }
        const terms = normalize(node, depth + 1);
        requireProof(terms.length === 1, "inverse-of-sum");
        return power(terms, MINUS_ONE);
    }
    return { normalize, reciprocal };
}

function call({ name, args }, recur) {
    const values = args.map(recur);
    if (name === "max") {
        return maximal(values.flat());
    }
    if (name === "min") {
        const minimum = values.find(a => values.every(b => covered(a, b)));
        requireProof(minimum != null, "incomparable-minimum");
        return minimum;
    }
    requireProof(values.length === 1, "invalid-arity");
    const [terms] = values;
    if (name === "sqrt") {
        return power(terms, HALF);
    }
    if (["floor", "ceil", "Piso", "TECHO"].includes(name)) {
        requireProof(terms.some(term => bounded(new Map(), term) && !bounded(term, new Map())), "rounding");
    } else {
        requireProof(name === "abs", "unknown-function");
    }
    return terms;
}

/**
 * -1 y 1 son inclusiones propias de clases O, no límites por un camino
 * particular. Una comparación nula distingue refutación de falta de prueba.
 */
export function compareOrders(left, right, domain) {
    try {
        const { normalize, reciprocal } = normalizer(domain);
        let a, b;
        try {
            a = normalize(left);
            b = normalize(right);
        } catch (error) {
            if (!(error instanceof Unproven) ||
                !["incomparable-minimum", "inverse-of-sum"].includes(error.message)) throw error;
            // Sólo se certifica igualdad por esta vía. Una desigualdad en las
            // formas duales no se informa con la dirección original.
            const x = reciprocal(left);
            const y = reciprocal(right);
            requireProof(x.length && y.length && covered(x, y) && covered(y, x), error.message);
            return { comparison: 0, relation: "equivalent" };
        }
        requireProof(a.length > 0 && b.length > 0, "zero-order");
        const ab = covered(a, b);
        const ba = covered(b, a);
        if (ab && ba) {
            return { comparison: 0, relation: "equivalent" };
        }
        const notAB = !ab && exceeds(a, b);
        const notBA = !ba && exceeds(b, a);
        if (ab && notBA) {
            return { comparison: -1, relation: "smaller" };
        }
        if (ba && notAB) {
            return { comparison: 1, relation: "larger" };
        }
        if (notAB && notBA) {
            return { comparison: null, relation: "incomparable" };
        }
        throw new Unproven("insufficient-dominance");
    } catch (error) {
        if (error instanceof Unproven) {
            return { comparison: null, relation: "unverified", reason: error.message };
        }
        throw error;
    }
}
