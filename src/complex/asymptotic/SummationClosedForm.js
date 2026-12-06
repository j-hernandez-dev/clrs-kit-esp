import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";

/**
 * Formas cerradas de sumatorias polinómicas.
 *
 * Una sumatoria anidada cuyo término es un polinomio en los índices y las
 * medidas (`Σ_{i=1}^{n} Σ_{j=i+1}^{n} (n - j)`) se reduce a un polinomio en
 * las medidas con las sumas de potencias de Faulhaber:
 * `Σ_{j=a}^{b} j^k = S_k(b) - S_k(a - 1)`. La fórmula sólo vale si el rango
 * no es «más que vacío» (`b ≥ a - 1`), y `max(0, L)` sólo se reemplaza por `L`
 * si `L` no es negativo en toda la región de índices. Ambas cosas se
 * comprueban en los vértices de la región: los índices tienen límites
 * afines anidados y las funciones son lineales en cada índice, así que sus
 * extremos están en los extremos de cada rango o donde un rango interno se
 * vacía.
 *
 * Los signos «a escala» se deciden en la diagonal: todas las medidas crecen
 * juntas y manda el coeficiente principal.
 *
 * Las constantes simbólicas (c) valen 1: son un mismo costo unitario
 * positivo. `PISO`, `TECHO`, `floor` y `ceil` se toman como su argumento: su
 * error es menor que 1 y no altera el orden del resultado.
 */
const MAX_POWER = 4;
const ROUNDING = new Set(["PISO", "TECHO", "floor", "ceil"]);

/**
 * Símbolos libres (sin los índices que liga cada sumatoria interna). Sólo
 * pueden ser medidas: los signos se deciden suponiendo que crecen.
 */
export function freeSymbols(expression, constantSymbols = new Set(["c"])) {
    const names = new Set();
    const visit = (node, bound) => {
        if (node == null || typeof node !== "object") {
            return;
        }

        if (Array.isArray(node)) {
            node.forEach(item => visit(item, bound));
            return;
        }

        if (node.kind === CostExpressionKind.SYMBOL) {
            if (!bound.has(node.name) && !constantSymbols.has(node.name)) {
                names.add(node.name);
            }

            return;
        }

        if (node.kind === CostExpressionKind.SUMMATION) {
            visit(node.lower, bound);
            visit(node.upper, bound);
            visit(node.term, new Set([...bound, node.index]));
            return;
        }

        Object.values(node).forEach(value => visit(value, bound));
    };

    visit(expression, new Set());

    return names;
}

export function closedFormSummation(expression, { constantSymbols = new Set(["c"]) } = {}) {
    try {
        const polynomial = toPolynomial(expression, [], constantSymbols);

        return polynomial == null ? null : fromPolynomial(polynomial);
    } catch (error) {
        if (error instanceof NotPolynomial) {
            return null;
        }

        throw error;
    }
}

class NotPolynomial extends Error {}

function fail() {
    throw new NotPolynomial();
}

// ---------------------------------------------------------------------
// Conversión de expresiones de costo
// ---------------------------------------------------------------------

/**
 * @param {object} node
 * @param {Array<{ index: string, lower: Map, upper: Map }>} scope
 *   Sumatorias que rodean al nodo, de la más externa a la más interna.
 */
function toPolynomial(node, scope, constantSymbols) {
    switch (node?.kind) {
        case CostExpressionKind.CONSTANT:
            return constant(node.value);
        case CostExpressionKind.SYMBOL:
            return constantSymbols.has(node.name)
                ? constant(1)
                : variable(node.name);
        case CostExpressionKind.GROUP:
            return toPolynomial(node.expression, scope, constantSymbols);
        case CostExpressionKind.SUM:
            return node.terms
                .map(term => toPolynomial(term, scope, constantSymbols))
                .reduce(add, constant(0));
        case CostExpressionKind.DIFFERENCE:
            return subtract(
                toPolynomial(node.left, scope, constantSymbols),
                toPolynomial(node.right, scope, constantSymbols)
            );
        case CostExpressionKind.PRODUCT:
            return node.factors
                .map(factor => toPolynomial(factor, scope, constantSymbols))
                .reduce(multiply, constant(1));
        case CostExpressionKind.QUOTIENT: {
            const denominator = toPolynomial(node.denominator, scope, constantSymbols);

            if (!isConstant(denominator) || constantValue(denominator) === 0) {
                fail();
            }

            return scale(
                toPolynomial(node.numerator, scope, constantSymbols),
                1 / constantValue(denominator)
            );
        }
        case CostExpressionKind.POWER: {
            const exponent = simplifyCostExpression(node.exponent);

            if (
                exponent.kind !== CostExpressionKind.CONSTANT ||
                !Number.isInteger(exponent.value) ||
                exponent.value < 0 ||
                exponent.value > MAX_POWER
            ) {
                fail();
            }

            const base = toPolynomial(node.base, scope, constantSymbols);
            let result = constant(1);

            for (let count = 0; count < exponent.value; count++) {
                result = multiply(result, base);
            }

            return result;
        }
        case CostExpressionKind.CALL:
            if (node.name === "LONG") {
                return variable(`LONG(${node.args.map(describe).join(", ")})`);
            }

            if (ROUNDING.has(node.name) && node.args.length === 1) {
                return toPolynomial(node.args[0], scope, constantSymbols);
            }

            return fail();
        case CostExpressionKind.MAXIMUM:
        case CostExpressionKind.MINIMUM:
            return extremum(node, scope, constantSymbols);
        case CostExpressionKind.SUMMATION:
            return summation(node, scope, constantSymbols);
        default:
            return fail();
    }
}

function describe(node) {
    return node?.kind === CostExpressionKind.SYMBOL ? node.name : "?";
}

/**
 * `max`/`min`: si todos los argumentos son constantes se calcula; `max(0, L)`
 * es `L` si `L` no es negativo en la región y `0` si no es positivo.
 */
function extremum(node, scope, constantSymbols) {
    const parts = node.expressions.map(part =>
        toPolynomial(part, scope, constantSymbols)
    );

    if (parts.every(isConstant)) {
        const values = parts.map(constantValue);

        return constant(
            node.kind === CostExpressionKind.MAXIMUM
                ? Math.max(...values)
                : Math.min(...values)
        );
    }

    if (node.kind !== CostExpressionKind.MAXIMUM || parts.length !== 2) {
        fail();
    }

    const zero = parts.findIndex(part =>
        isConstant(part) && constantValue(part) === 0
    );

    if (zero < 0) {
        fail();
    }

    const linear = parts[1 - zero];

    if (nonNegativeOnRegion(linear, scope)) {
        return linear;
    }

    if (nonNegativeOnRegion(scale(linear, -1), scope)) {
        return constant(0);
    }

    return fail();
}

function summation(node, scope, constantSymbols) {
    if (node.step !== 1) {
        fail();
    }

    const lower = toPolynomial(node.lower, scope, constantSymbols);
    const upper = toPolynomial(node.upper, scope, constantSymbols);

    // b - a + 1 ≥ 0 en toda la región exterior: un rango vacío da 0.
    if (!nonNegativeOnRegion(add(subtract(upper, lower), constant(1)), scope)) {
        fail();
    }

    const inner = [...scope, { index: node.index, lower, upper }];
    const term = toPolynomial(node.term, inner, constantSymbols);
    const powers = coefficientsIn(term, node.index);

    if (powers.length - 1 > MAX_POWER) {
        fail();
    }

    let result = constant(0);
    const below = subtract(lower, constant(1));

    powers.forEach((coefficient, power) => {
        if (isZero(coefficient)) {
            return;
        }

        result = add(
            result,
            multiply(
                coefficient,
                subtract(
                    faulhaber(power, upper),
                    faulhaber(power, below)
                )
            )
        );
    });

    return result;
}

/**
 * `S_k(x) = Σ_{j=0}^{x} j^k` como polinomio en `x`.
 */
function faulhaber(power, x) {
    const one = constant(1);
    const plus = add(x, one);

    switch (power) {
        case 0:
            return plus;
        case 1:
            return scale(multiply(x, plus), 1 / 2);
        case 2:
            return scale(
                multiply(multiply(x, plus), add(scale(x, 2), one)),
                1 / 6
            );
        case 3: {
            const half = scale(multiply(x, plus), 1 / 2);

            return multiply(half, half);
        }
        case 4:
            return scale(
                multiply(
                    multiply(multiply(x, plus), add(scale(x, 2), one)),
                    subtract(
                        add(scale(multiply(x, x), 3), scale(x, 3)),
                        one
                    )
                ),
                1 / 30
            );
        default:
            return fail();
    }
}

// ---------------------------------------------------------------------
// Signo en la región de índices
// ---------------------------------------------------------------------

/**
 * `p ≥ 0` en toda la región de los índices de `scope` (y a escala en las
 * medidas). `p` debe ser lineal en cada índice.
 *
 * Se eliminan los índices del más interno al más externo: un polinomio lineal
 * en un índice alcanza su mínimo en un extremo de su rango, así que basta
 * pedirlo en ambos extremos. Los índices externos se recorren sólo donde los
 * rangos internos no están vacíos; esos puntos son los extremos del rango
 * externo o la raíz donde un rango interno se vacía.
 */
function nonNegativeOnRegion(polynomial, scope) {
    return check(
        [polynomial],
        scope,
        [],
        new Set(scope.map(level => level.index))
    );
}

function check(polynomials, scope, emptiness, indices) {
    if (scope.length === 0) {
        return polynomials.every(polynomial => diagonalSign(polynomial) >= 0);
    }

    const level = scope[scope.length - 1];
    const outer = scope.slice(0, -1);
    const index = level.index;

    if (polynomials.some(polynomial => degreeIn(polynomial, index) > 1)) {
        return false;
    }

    // Puntos candidatos del índice: sus extremos y las raíces donde se vacía
    // algún rango interno.
    const candidates = [level.lower, level.upper];
    const constraints = emptiness.filter(constraint =>
        degreeIn(constraint, index) > 0
    );

    for (const constraint of constraints) {
        const root = linearRoot(constraint, index);

        if (root == null) {
            return false;
        }

        candidates.push(root);
    }

    const next = [];

    for (const candidate of candidates) {
        const substituted = emptiness.map(constraint =>
            substitute(constraint, index, candidate)
        );

        // Un punto donde algún rango interno queda vacío no pertenece a la
        // región. Si la condición aún depende de otros índices, el punto se
        // conserva: comprobar de más sólo hace más estricta la prueba.
        if (
            substituted.some(value =>
                !mentionsAny(value, indices) &&
                diagonalSign(value) < 0
            )
        ) {
            continue;
        }

        next.push(
            ...polynomials.map(polynomial =>
                substitute(polynomial, index, candidate)
            )
        );
    }

    // El rango de este índice, visto desde afuera, también debe no estar
    // vacío.
    return check(
        next,
        outer,
        [
            ...emptiness
                .filter(constraint => degreeIn(constraint, index) === 0),
            subtract(level.upper, level.lower)
        ],
        indices
    );
}

function mentionsAny(polynomial, names) {
    for (const key of polynomial.keys()) {
        if (Object.keys(parseMonomial(key)).some(name => names.has(name))) {
            return true;
        }
    }

    return false;
}

function linearRoot(polynomial, name) {
    const [rest, slope] = coefficientsIn(polynomial, name);

    if (slope == null || !isConstant(slope) || constantValue(slope) === 0) {
        return null;
    }

    return scale(rest ?? constant(0), -1 / constantValue(slope));
}

/**
 * Signo a escala: todas las variables restantes crecen juntas (`t → ∞`).
 */
function diagonalSign(polynomial) {
    let bestDegree = -1;
    const byDegree = new Map();

    for (const [key, coefficient] of polynomial) {
        const degree = key === ""
            ? 0
            : key.split("*").reduce((total, part) => {
                const [, power] = part.split("^");

                return total + (power == null ? 1 : Number(power));
            }, 0);

        byDegree.set(degree, (byDegree.get(degree) ?? 0) + coefficient);
    }

    for (const [degree, coefficient] of byDegree) {
        if (Math.abs(coefficient) > 1e-9 && degree > bestDegree) {
            bestDegree = degree;
        }
    }

    if (bestDegree < 0) {
        return 0;
    }

    return Math.sign(byDegree.get(bestDegree));
}

// ---------------------------------------------------------------------
// Polinomios: Map de monomio («x^2*y») a coeficiente
// ---------------------------------------------------------------------

function constant(value) {
    return value === 0 ? new Map() : new Map([["", value]]);
}

function variable(name) {
    return new Map([[monomialKey({ [name]: 1 }), 1]]);
}

function isConstant(polynomial) {
    return [...polynomial.keys()].every(key => key === "");
}

function constantValue(polynomial) {
    return polynomial.get("") ?? 0;
}

function isZero(polynomial) {
    return [...polynomial.values()].every(value => Math.abs(value) < 1e-12);
}

function add(left, right) {
    const result = new Map(left);

    for (const [key, value] of right) {
        const next = (result.get(key) ?? 0) + value;

        if (Math.abs(next) < 1e-12) {
            result.delete(key);
        } else {
            result.set(key, next);
        }
    }

    return result;
}

function scale(polynomial, factor) {
    if (factor === 0) {
        return new Map();
    }

    return new Map(
        [...polynomial].map(([key, value]) => [key, value * factor])
    );
}

function subtract(left, right) {
    return add(left, scale(right, -1));
}

function multiply(left, right) {
    let result = new Map();

    for (const [leftKey, leftValue] of left) {
        for (const [rightKey, rightValue] of right) {
            const powers = parseMonomial(leftKey);

            for (const [name, power] of Object.entries(parseMonomial(rightKey))) {
                powers[name] = (powers[name] ?? 0) + power;
            }

            result = add(
                result,
                new Map([[monomialKey(powers), leftValue * rightValue]])
            );
        }
    }

    return result;
}

function degreeIn(polynomial, name) {
    let degree = 0;

    for (const key of polynomial.keys()) {
        degree = Math.max(degree, parseMonomial(key)[name] ?? 0);
    }

    return degree;
}

/**
 * Coeficientes de cada potencia de `name` (polinomios sin `name`).
 */
function coefficientsIn(polynomial, name) {
    const result = [];

    for (const [key, value] of polynomial) {
        const powers = parseMonomial(key);
        const power = powers[name] ?? 0;

        delete powers[name];

        result[power] = add(
            result[power] ?? new Map(),
            new Map([[monomialKey(powers), value]])
        );
    }

    for (let power = 0; power < result.length; power++) {
        result[power] ??= new Map();
    }

    return result;
}

function substitute(polynomial, name, value) {
    let result = new Map();

    coefficientsIn(polynomial, name).forEach((coefficient, power) => {
        let term = coefficient;

        for (let count = 0; count < power; count++) {
            term = multiply(term, value);
        }

        result = add(result, term);
    });

    return result;
}

function monomialKey(powers) {
    return Object.entries(powers)
        .filter(([, power]) => power !== 0)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([name, power]) => power === 1 ? name : `${name}^${power}`)
        .join("*");
}

function parseMonomial(key) {
    if (key === "") {
        return {};
    }

    return Object.fromEntries(
        key.split("*").map(part => {
            const caret = part.lastIndexOf("^");

            return caret < 0
                ? [part, 1]
                : [part.slice(0, caret), Number(part.slice(caret + 1))];
        })
    );
}

function fromPolynomial(polynomial) {
    const terms = [...polynomial].map(([key, coefficient]) => {
        const powers = parseMonomial(key);
        const factors = Object.entries(powers).map(([name, power]) => {
            const base = name.startsWith("LONG(")
                ? Cost.call("LONG", [Cost.symbol(name.slice(5, -1))])
                : Cost.symbol(name);

            return power === 1 ? base : Cost.power(base, Cost.constant(power));
        });

        return factors.length === 0
            ? Cost.constant(coefficient)
            : Cost.product([Cost.constant(coefficient), ...factors]);
    });

    return simplifyCostExpression(
        terms.length === 0
            ? Cost.constant(0)
            : terms.length === 1
                ? terms[0]
                : Cost.sum(terms)
    );
}
