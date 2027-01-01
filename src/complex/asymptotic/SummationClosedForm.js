import { CostExpressionKind } from "../algebra/CostExpression.js";
import { expressionSymbols } from "../algebra/CostExpressionSymbols.js";
import { MAX_POWER, powerSum } from "../summation/PowerSums.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { StandardFunctionName as S, lengthSymbol, isLengthSymbol, lengthSymbolTarget } from "../../standard-library/LibraryNames.js";
import { roundingOf, roundingToward } from "../../standard-library/Rounding.js";
import { COST_UNIT_NAME } from "../algebra/CostUnit.js";
import { nameTable } from "../algebra/NameTable.js";
import { InternalCall } from "../algebra/InternalCall.js";
import { isRounding } from "../algebra/RoundingCall.js";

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
 * Una medida no impone un orden sobre otra independiente. Las constantes
 * simbólicas (c) valen 1. Eliminar redondeos sólo es exacto si el
 * polinomio interior ya toma valores enteros.
 */

/**
 * Símbolos libres (sin los índices que liga cada sumatoria interna). Sólo
 * pueden ser medidas: los signos se deciden suponiendo que crecen.
 */
export function freeSymbols(expression, constantSymbols = new Set([COST_UNIT_NAME])) {
    return new Set([...expressionSymbols(expression)].filter(name => !constantSymbols.has(name)));
}

class NotPolynomial extends Error {}

/**
 * Un polinomio con el mismo orden que la sumatoria (la propia suma, salvo que
 * haya medidas redondeadas), o `null` si no tiene esa forma.
 *
 * Con una medida redondeada como único obstáculo se prueban todas sus clases
 * N = d·t + r: no basta evaluar un tamaño por clase.
 *
 * @param {object} expression
 * @param {Set<string>} [constants]
 * @param {Set<string>} [small] Nombres que también valen poco: no se puede dar por
 *   nulo `max(0, 5 - i)`.
 */
export function summationGrowth(expression, constants = new Set([COST_UNIT_NAME]), small = new Set()) {
    try {
        return fromPolynomial(toPolynomial(expression, [], { constants, small }));
    } catch (error) {
        if (!(error instanceof NotPolynomial)) throw error;
        if (!(error instanceof RoundedMeasure)) return null;
        const { name, period } = error;
        let degree = null;
        for (let r = 0; r < period; r++) {
            const size = add(scale(variable(name), period), constant(r));
            let polynomial;
            try {
                polynomial = toPolynomial(expression, [], { constants, small, name, size });
            } catch (cause) {
                if (cause instanceof NotPolynomial) return null;
                throw cause;
            }
            if ([...polynomial.keys()].some(key =>
                Object.keys(parseMonomial(key)).some(symbol => symbol !== name)
            )) return null;
            const k = degreeIn(polynomial, name);
            if (eventualSign(polynomial) !== 1 || degree != null && k !== degree) return null;
            degree = k;
        }
        return degree === 0 ? Cost.constant(1) : fromPolynomial(new Map([[monomialKey({ [name]: degree }), 1]]));
    }
}

class RoundedMeasure extends NotPolynomial {
    constructor(name, period) {
        super();
        this.name = name;
        this.period = period;
    }
}

function roundPolynomial(inner, operation, scope) {
    const fractional = [...inner].filter(([key, value]) => key !== "" && !Number.isSafeInteger(value));
    if (!fractional.length) {
        const offset = inner.get("") ?? 0;
        const { round, shifts } = roundingOf(operation) ??
            roundingToward(operation === InternalCall.CEILING ? "ceiling" : "floor");
        // Quitar los decimales sólo es exacto si se sabe que el total no es negativo.
        if (!shifts && [...inner.values()].some(value => value < 0)) fail();
        return add(inner, constant(round(offset) - offset));
    }
    if (fractional.length !== 1) fail();
    const [[name, factor]] = fractional;
    if (name.includes("*") || name.includes("^") || scope.some(level => level.index === name)) fail();
    for (let d = 2; d <= 8; d++) {
        if (Number.isSafeInteger(factor * d)) throw new RoundedMeasure(name, d);
    }
    return fail();
}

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
function toPolynomial(node, scope, basis) {
    switch (node?.kind) {
        case CostExpressionKind.CONSTANT:
            return constant(node.value);
        case CostExpressionKind.SYMBOL:
            return basis.constants.has(node.name) && !scope.some(level => level.index === node.name)
                ? constant(1)
                : basis.name === node.name ? basis.size : variable(node.name);
        case CostExpressionKind.GROUP:
            return toPolynomial(node.expression, scope, basis);
        case CostExpressionKind.SUM:
            return node.terms
                .map(term => toPolynomial(term, scope, basis))
                .reduce(add, constant(0));
        case CostExpressionKind.DIFFERENCE:
            return subtract(
                toPolynomial(node.left, scope, basis),
                toPolynomial(node.right, scope, basis)
            );
        case CostExpressionKind.PRODUCT:
            return node.factors
                .map(factor => toPolynomial(factor, scope, basis))
                .reduce(multiply, constant(1));
        case CostExpressionKind.QUOTIENT: {
            const denominator = toPolynomial(node.denominator, scope, basis);

            if (!isConstant(denominator) || constantValue(denominator) === 0) {
                fail();
            }

            return scale(
                toPolynomial(node.numerator, scope, basis),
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

            const base = toPolynomial(node.base, scope, basis);
            let result = constant(1);

            for (let count = 0; count < exponent.value; count++) {
                result = multiply(result, base);
            }

            return result;
        }
        case CostExpressionKind.CALL:
            if (node.name === S.LENGTH) {
                // La longitud de un valor calculado no tiene un nombre propio.
                if (node.args[0]?.kind !== CostExpressionKind.SYMBOL) {
                    return fail();
                }

                const name = lengthSymbol(node.args[0].name);
                return basis.name === name ? basis.size : variable(name);
            }

            if (isRounding(node.name) && node.args.length === 1) {
                const inner = toPolynomial(node.args[0], scope, basis);
                return roundPolynomial(inner, node.name, scope);
            }

            return fail();
        case CostExpressionKind.MAXIMUM:
        case CostExpressionKind.MINIMUM:
            return extremum(node, scope, basis);
        case CostExpressionKind.SUMMATION:
            return summation(node, scope, basis);
        default:
            return fail();
    }
}

/**
 * `max`/`min`: si todos los argumentos son constantes se calcula; `max(0, L)`
 * es `L` si `L` no es negativo en la región y `0` si no es positivo.
 */
function extremum(node, scope, basis) {
    const parts = node.expressions.map(part =>
        toPolynomial(part, scope, basis)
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

    if (!mentionsAny(linear, basis.small) && nonNegativeOnRegion(scale(linear, -1), scope)) {
        return constant(0);
    }

    return fail();
}

function summation(node, scope, basis) {
    if (node.step !== 1 || basis.name === node.index || scope.some(level => level.index === node.index)) {
        fail();
    }

    const lower = toPolynomial(node.lower, scope, basis);
    const upper = toPolynomial(node.upper, scope, basis);
    // S_k sólo es una identidad de suma discreta en extremos enteros.
    if (![...lower.values(), ...upper.values()].every(Number.isSafeInteger)) fail();

    // b - a + 1 ≥ 0 en toda la región exterior: un rango vacío da 0.
    if (!nonNegativeOnRegion(add(subtract(upper, lower), constant(1)), scope)) {
        fail();
    }

    const inner = [...scope, { index: node.index, lower, upper }];
    const term = toPolynomial(node.term, inner, basis);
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
    return powerSum(add(x, constant(1)), power, {
        constant, add, multiply, divide: (p, d) => scale(p, 1 / d)
    });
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
        return polynomials.every(polynomial => {
            const sign = eventualSign(polynomial);
            return sign != null && sign >= 0;
        });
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
                eventualSign(value) === -1
            )
        ) {
            continue;
        }

        if (next.length + polynomials.length > 512) fail();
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
 * Signo a escala sin fijar una proporción entre medidas independientes.
 */
function eventualSign(polynomial) {
    const terms = [...polynomial].map(([key, value]) => ({ powers: parseMonomial(key), value }));
    if (new Set(terms.flatMap(term => Object.keys(term.powers))).size > 1) {
        // Un monomio desaparece frente a otro sólo si éste lo domina en
        // cada medida. Evaluar m=n ocultaría el cambio de signo de n-m.
        const leading = terms.filter(({ powers }) => !terms.some(other =>
            powers !== other.powers && Object.entries(powers).every(([name, power]) =>
                (other.powers[name] ?? 0) >= power
            )
        ));
        const signs = new Set(leading.map(term => Math.sign(term.value)));
        return signs.size === 1 ? Math.sign(leading[0].value) : null;
    }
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
    if (left.size * right.size > 4096) fail();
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
    const powers = nameTable();

    if (key !== "") {
        for (const part of key.split("*")) {
            const caret = part.lastIndexOf("^");

            if (caret < 0) {
                powers[part] = 1;
            } else {
                powers[part.slice(0, caret)] = Number(part.slice(caret + 1));
            }
        }
    }

    return powers;
}

function fromPolynomial(polynomial) {
    const terms = [...polynomial].map(([key, coefficient]) => {
        const powers = parseMonomial(key);
        const factors = Object.entries(powers).map(([name, power]) => {
            const base = isLengthSymbol(name)
                ? Cost.call(S.LENGTH, [Cost.symbol(lengthSymbolTarget(name))])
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
