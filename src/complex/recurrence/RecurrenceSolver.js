import {
    CostExpressionKind
} from "../algebra/CostExpression.js";
import {
    createUnknownOrder,
    exponentialOrder,
    logarithmicOrder,
    multiplyOrders,
    polylogarithmicOrder,
    powerOrder,
    sumOrders,
    variableOrder,
    withOrderMetadata
} from "../asymptotic/AsymptoticOrder.js";
import {
    createRecurrenceAnalysis,
    RecurrenceAnalysisStatus
} from "./RecurrenceAnalysis.js";
import {
    RecurrenceExtractor
} from "./RecurrenceExtractor.js";
import {
    AdvancedRecurrenceSolver
} from "./AdvancedRecurrenceSolver.js";

const EPSILON = 1e-8;

export class RecurrenceSolver {

    constructor(options = {}) {
        this.extractor =
            options.extractor ??
            new RecurrenceExtractor();
        this.advancedSolver =
            options.advancedSolver ??
            new AdvancedRecurrenceSolver();
    }

    solve(
        expression,
        {
            functionName,
            classify,
            measure = null,
            location = null,
            recursiveNames =
                new Set([functionName]),
            resolveRelation = null,
            soundness = null,
            scenario = "worst"
        }
    ) {
        const forms =
            this.extractor.extract(
                expression,
                functionName,
                {
                    recursiveNames,
                    resolveRelation
                }
            );
        const recursiveForms =
            forms.filter(
                form =>
                    form.recursive
            );

        if (
            recursiveForms.length === 0
        ) {
            return Object.freeze({
                applicable: false,
                order: null,
                analysis: null
            });
        }

        if (
            soundness?.applicable === true &&
            soundness.terminationProven !== true
        ) {
            const order = createUnknownOrder(
                soundness.code ??
                    "CLRS_RECURRENCE_TERMINATION_UNPROVEN",
                soundness.message ??
                    `No se demostró que la recurrencia de ${functionName} alcance un caso base.`
            );
            const analysis =
                createRecurrenceAnalysis({
                    status:
                        RecurrenceAnalysisStatus
                            .UNSUPPORTED,
                    order,
                    scenario,
                    method:
                        "soundness-firewall",
                    code: order.code,
                    message: order.message,
                    measure,
                    branches:
                        recursiveForms.length,
                    boundKind: "upper",
                    evidence:
                        soundness.evidence ?? [],
                    soundness,
                    location
                });

            return Object.freeze({
                applicable: true,
                order,
                analysis
            });
        }

        const solutions =
            forms.map(form =>
                this.solveForm(
                    form,
                    classify,
                    measure
                )
            );
        const order =
            sumOrders(
                solutions.map(
                    solution =>
                        solution.order
                )
            );
        const failed =
            solutions.find(
                solution =>
                    !solution.order.known
            );
        const collectedMethods =
            solutions
                .map(solution =>
                    solution.method
                )
                .filter(Boolean);
        const recursiveMethods =
            collectedMethods.filter(
                method =>
                    method !== "base-case"
            );
        const methods =
            new Set(
                recursiveMethods.length > 0
                    ? recursiveMethods
                    : collectedMethods
            );
        const method =
            methods.size === 1
                ? [...methods][0]
                : methods.size > 1
                    ? "branch-combination"
                    : null;
        const boundKind =
            solutions.some(solution =>
                solution.boundKind ===
                "upper"
            )
                ? "upper"
                : "tight";
        const characteristic =
            commonCharacteristic(
                solutions
            );
        const evidence =
            [...new Set(
                solutions.flatMap(
                    solution =>
                        solution.evidence ?? []
                )
            )];
        // Cota inferior del mejor caso (partición variable): la de la rama
        // recursiva, si todas las ramas la tienen o son casos base.
        const bestLowers = solutions
            .filter(candidate => candidate.method !== "base-case")
            .map(candidate => candidate.bestLower);
        const bestLower =
            bestLowers.length > 0 &&
            bestLowers.every(Boolean)
                ? sumOrders(bestLowers)
                : null;
        const analysis =
            createRecurrenceAnalysis({
                status:
                    order.known
                        ? RecurrenceAnalysisStatus
                            .SOLVED
                        : RecurrenceAnalysisStatus
                            .UNSUPPORTED,
                order,
                scenario,
                method,
                code:
                    failed?.order.code ??
                    null,
                message:
                    failed?.order.message ??
                    null,
                measure,
                branches:
                    forms.length,
                boundKind,
                characteristic,
                evidence,
                soundness,
                location
            });

        return Object.freeze({
            applicable: true,
            order,
            analysis,
            bestLower
        });
    }

    solveForm(
        form,
        classify,
        measure = null
    ) {
        if (form.code != null) {
            return solution(
                createUnknownOrder(
                    form.code,
                    form.message
                )
            );
        }

        const toll =
            classify(form.toll);
        const terms =
            form.terms
                .map(term => ({
                    ...term,
                    constant:
                        numericConstant(
                            term.coefficient
                        )
                }))
                .filter(term =>
                    term.constant !== 0
                );

        if (terms.length === 0) {
            return solution(
                toll,
                "base-case"
            );
        }

        if (
            terms.every(term =>
                term.relation.kind ===
                "division"
            )
        ) {
            return this.solveDivision(
                terms,
                toll,
                measure
            );
        }

        if (
            terms.every(term =>
                term.relation.kind ===
                "decrement"
            )
        ) {
            return this.solveDecrement(
                terms,
                toll,
                measure
            );
        }

        if (
            terms.every(term =>
                term.relation.kind === "power"
            )
        ) {
            return this.advancedSolver
                .solvePowerReduction(
                    terms,
                    toll,
                    measureParameter(measure)
                );
        }

        // Reducción euclidiana: Lamé acota los pasos por O(log b).
        if (
            terms.length === 1 &&
            terms[0].relation.kind === "euclid" &&
            toll.known &&
            polynomialDegree(toll) === 0
        ) {
            return solution(
                withOrderMetadata(
                    logarithmicOrder("n"),
                    { boundKind: "upper" }
                ),
                "lame",
                {
                    boundKind: "upper",
                    evidence: [
                        "Cada llamada reemplaza (a, b) por (b, a % b): el divisor decrece hasta 0.",
                        "Por el teorema de Lamé, cada dos pasos el divisor al menos se reduce a la mitad."
                    ]
                }
            );
        }

        // Subproblemas de tamaño acotado pero variable (quicksort: q - p y
        // r - q con q en [p, r]) no son decrementos exactos: tratarlos como
        // T(n - 1) daría una cota exponencial inútil.
        if (
            terms.some(term =>
                term.relation.kind === "bounded"
            )
        ) {
            const split = solveVariableSplit(
                terms,
                toll,
                measure
            );

            if (split != null) {
                return split;
            }

            return solution(
                createUnknownOrder(
                    "CLRS_RECURRENCE_VARIABLE_SPLIT",
                    "La recursión divide el problema en partes de tamaño variable; su terminación está demostrada, pero resolverla requiere razonar sobre todas las particiones posibles."
                )
            );
        }

        return this.advancedSolver
            .solveMixed(
                terms,
                toll,
                upperTerms =>
                    this.solveDecrement(
                        upperTerms,
                        toll
                    )
            );
    }

    solveDivision(
        terms,
        toll,
        measure = null
    ) {
        if (!toll.known) {
            return solution(toll);
        }

        const variableTerms =
            terms.filter(term =>
                term.constant == null
            );

        if (variableTerms.length > 0) {
            return this.advancedSolver
                .solveVariableDivision(
                    terms,
                    toll,
                    measureParameter(
                        measure
                    )
                );
        }

        if (
            terms.some(term =>
                term.constant < 0
            )
        ) {
            return solution(
                createUnknownOrder(
                    "CLRS_RECURRENCE_VARIABLE_BRANCHING",
                    "El número de subproblemas de una recurrencia divide y vencerás debe ser no negativo."
                )
            );
        }

        const characteristic =
            solveDivisionExponent(
                terms
            );

        if (characteristic == null) {
            return solution(
                createUnknownOrder(
                    "CLRS_RECURRENCE_DIVISION_UNSUPPORTED",
                    "No se pudo calcular el exponente característico de la recurrencia."
                )
            );
        }

        const order =
            solvePolynomialToll(
                toll,
                characteristic
            );
        const ratios =
            new Set(
                terms.map(term =>
                    rounded(
                        term.relation
                            .ratio
                    )
                )
            );

        return solution(
            order,
            ratios.size === 1
                ? "master-theorem"
                : "akra-bazzi"
        );
    }

    solveDecrement(
        terms,
        toll,
        measure = null
    ) {
        if (!toll.known) {
            return solution(toll);
        }

        const variableTerms =
            terms.filter(term =>
                term.constant == null
            );

        if (variableTerms.length > 0) {
            return this.solveVariableBranching(
                terms,
                toll,
                measure
            );
        }

        const total =
            terms.reduce(
                (sum, term) =>
                    sum +
                    term.constant,
                0
            );

        if (
            approximatelyEqual(
                total,
                1
            )
        ) {
            return solution(
                accumulateToll(toll),
                "substitution"
            );
        }

        if (total < 1) {
            return solution(
                toll,
                "substitution"
            );
        }

        const base =
            solveCharacteristicBase(
                terms
            );

        if (base == null) {
            return solution(
                createUnknownOrder(
                    "CLRS_RECURRENCE_CHARACTERISTIC_UNSUPPORTED",
                    "No se pudo calcular la raíz dominante de la recurrencia aditiva."
                )
            );
        }

        const homogeneous =
            exponentialOrder(
                rounded(base)
            );

        return solution(
            combineCharacteristicAndToll(
                homogeneous,
                toll,
                base
            ),
            "characteristic-root"
        );
    }

    solveVariableBranching(
        terms,
        toll,
        measure = null
    ) {
        return this.advancedSolver
            .solveVariableDecrement(
                terms,
                toll,
                measureParameter(
                    measure
                )
            );
    }
}

/**
 * División con pivote libre: T(n) = T(k) + T(n - 1 - k) + Θ(n^d), k ∈
 * [0, n - 1], con las dos llamadas complementarias (sus medidas suman la
 * medida menos uno para cualquier pivote).
 *
 * - Peor caso: por convexidad de n^{d+1}, el máximo está en los extremos
 *   (k = 0): O(n^{d+1}) para toda ejecución.
 * - Mejor caso: por convexidad de n log n (o n^d), el mínimo está en el
 *   equilibrio: toda ejecución cuesta Ω(n log n) si d = 1, Ω(n) si d = 0 y
 *   Ω(n^d) si d > 1.
 *
 * Ninguna de las dos cotas afirma que un pivote concreto ocurra: el peor
 * caso queda como cota superior y el mejor como cota inferior.
 */
function solveVariableSplit(terms, toll, measure) {
    if (
        !toll.known ||
        terms.length !== 2 ||
        !terms.every(term =>
            term.relation.kind === "bounded" &&
            term.relation.next != null &&
            term.constant === 1
        ) ||
        terms[0].relation.split == null ||
        terms[0].relation.split !== terms[1].relation.split ||
        measure?.affine == null
    ) {
        return null;
    }

    const split = terms[0].relation.split;
    const total = {};
    let constant = 0;

    for (const term of terms) {
        for (const [name, value] of Object.entries(term.relation.next.coefficients)) {
            total[name] = (total[name] ?? 0) + value;
        }

        constant += term.relation.next.constant;
    }

    const expected = measure.affine;
    const names = new Set([
        ...Object.keys(total),
        ...Object.keys(expected.coefficients)
    ]);
    const complementary =
        Math.abs((total[split] ?? 0)) < 1e-9 &&
        [...names]
            .filter(name => name !== split)
            .every(name =>
                Math.abs((total[name] ?? 0) - (expected.coefficients[name] ?? 0)) < 1e-9
            ) &&
        Math.abs(constant - (expected.constant - 1)) < 1e-9 &&
        terms.every(term =>
            Math.abs(Math.abs(term.relation.next.coefficients[split] ?? 0) - 1) < 1e-9
        );
    const degree = polynomialDegree(toll);

    if (!complementary || degree == null) {
        return null;
    }

    const n = variableOrder("n");
    const worst = withOrderMetadata(
        powerOrder(n, degree + 1),
        { boundKind: "upper" }
    );
    const best = degree === 0
        ? n
        : degree === 1
            ? multiplyOrders([n, logarithmicOrder("n")])
            : powerOrder(n, degree);

    return solution(
        worst,
        "variable-split",
        {
            boundKind: "upper",
            bestLower:
                (toll.boundKind ?? "tight") === "tight"
                    ? best
                    : null,
            evidence: [
                "Las dos llamadas recursivas reciben partes complementarias del problema para cualquier pivote.",
                "El peor reparto es el más desigual: toda ejecución cuesta a lo más el orden del extremo.",
                "El mejor reparto es el equilibrado: toda ejecución cuesta al menos el orden del equilibrio."
            ]
        }
    );
}

function polynomialDegree(order) {
    if (order.terms.length !== 1) {
        return null;
    }

    const [term] = order.terms;
    const powers = Object.entries(term.polynomial ?? {});

    if (
        (term.specialFactors?.length ?? 0) > 0 ||
        Object.keys(term.logarithmic ?? {}).length > 0 ||
        powers.length > 1 ||
        (powers.length === 1 && powers[0][0] !== "n")
    ) {
        return null;
    }

    const degree = powers.length === 0 ? 0 : powers[0][1];

    return Number.isInteger(degree) && degree >= 0 ? degree : null;
}

function solution(
    order,
    method = null,
    options = {}
) {
    return {
        order,
        method,
        bestLower: options.bestLower ?? null,
        boundKind:
            options.boundKind ??
            "tight",
        characteristic:
            options.characteristic ??
            null,
        evidence:
            options.evidence ?? []
    };
}

function commonCharacteristic(solutions) {
    const recursiveSolutions =
        solutions
            .filter(candidate =>
                candidate.method !==
                    "base-case"
            );

    if (
        recursiveSolutions.length === 0 ||
        recursiveSolutions.some(
            candidate =>
                candidate.characteristic == null
        )
    ) {
        return null;
    }

    const values =
        recursiveSolutions.map(
            candidate =>
                candidate.characteristic
        );
    const first = values[0];
    const key = JSON.stringify(first);

    return values.every(value =>
        JSON.stringify(value) === key
    )
        ? first
        : null;
}

function measureParameter(measure) {
    return measure?.kind === "parameter"
        ? measure.parameter
        : null;
}

export function numericConstant(expression) {
    switch (expression.kind) {
        case CostExpressionKind.CONSTANT:
            return expression.value;
        case CostExpressionKind.SYMBOL:
            return expression.name === "c"
                ? 1
                : null;
        case CostExpressionKind.GROUP:
            return numericConstant(
                expression.expression
            );
        case CostExpressionKind.SUM: {
            const values =
                expression.terms.map(
                    numericConstant
                );

            return values.some(
                value =>
                    value == null
            )
                ? null
                : values.reduce(
                    (sum, value) =>
                        sum + value,
                    0
                );
        }
        case CostExpressionKind.DIFFERENCE: {
            const left =
                numericConstant(
                    expression.left
                );
            const right =
                numericConstant(
                    expression.right
                );

            return (
                left == null ||
                right == null
            )
                ? null
                : left - right;
        }
        case CostExpressionKind.PRODUCT: {
            const values =
                expression.factors.map(
                    numericConstant
                );

            return values.some(
                value =>
                    value == null
            )
                ? null
                : values.reduce(
                    (product, value) =>
                        product * value,
                    1
                );
        }
        case CostExpressionKind.QUOTIENT: {
            const numerator =
                numericConstant(
                    expression.numerator
                );
            const denominator =
                numericConstant(
                    expression.denominator
                );

            return (
                numerator == null ||
                denominator == null ||
                denominator === 0
            )
                ? null
                : numerator /
                    denominator;
        }
        default:
            return null;
    }
}

function solveDivisionExponent(terms) {
    const equation =
        exponent =>
            terms.reduce(
                (sum, term) =>
                    sum +
                    term.constant *
                    Math.pow(
                        term.relation.ratio,
                        exponent
                    ),
                0
            );

    if (equation(0) <= 1) {
        return 0;
    }

    let lower = 0;
    let upper = 1;

    while (
        equation(upper) > 1 &&
        upper < 1024
    ) {
        upper *= 2;
    }

    if (upper >= 1024) {
        return null;
    }

    for (
        let iteration = 0;
        iteration < 100;
        iteration++
    ) {
        const middle =
            (lower + upper) / 2;

        if (equation(middle) > 1) {
            lower = middle;
        } else {
            upper = middle;
        }
    }

    return rounded(
        (lower + upper) / 2
    );
}

export function solvePolynomialToll(
    toll,
    characteristic
) {
    const comparable =
        polynomialLogProfile(
            toll
        );
    const critical =
        polylogarithmicOrder(
            "n",
            characteristic,
            0
        );

    if (comparable == null) {
        return sumOrders([
            critical,
            toll
        ]);
    }

    if (
        comparable.polynomial <
        characteristic - EPSILON
    ) {
        return critical;
    }

    if (
        comparable.polynomial >
        characteristic + EPSILON
    ) {
        return toll;
    }

    return polylogarithmicOrder(
        "n",
        characteristic,
        comparable.logarithmic + 1
    );
}

function polynomialLogProfile(order) {
    if (
        !order.known ||
        order.terms.length !== 1
    ) {
        return null;
    }

    const [term] =
        order.terms;
    const polynomialNames =
        Object.keys(
            term.polynomial
        );
    const logarithmicNames =
        Object.keys(
            term.logarithmic
        );

    if (
        term.specialFactors.length > 0 ||
        polynomialNames.some(
            name =>
                name !== "n"
        ) ||
        logarithmicNames.some(
            name =>
                name !== "n"
        )
    ) {
        return null;
    }

    return {
        polynomial:
            term.polynomial.n ?? 0,
        logarithmic:
            term.logarithmic.n ?? 0
    };
}

export function accumulateToll(toll) {
    if (
        toll.terms.some(term =>
            term.specialFactors
                .length > 0
        )
    ) {
        return toll;
    }

    return multiplyOrders([
        variableOrder("n"),
        toll
    ]);
}

function solveCharacteristicBase(terms) {
    const equation =
        base =>
            terms.reduce(
                (sum, term) =>
                    sum +
                    term.constant /
                    Math.pow(
                        base,
                        term.relation.amount
                    ),
                0
            );
    let lower = 1;
    let upper = 2;

    while (
        equation(upper) > 1 &&
        upper < 1e12
    ) {
        upper *= 2;
    }

    if (upper >= 1e12) {
        return null;
    }

    for (
        let iteration = 0;
        iteration < 100;
        iteration++
    ) {
        const middle =
            (lower + upper) / 2;

        if (equation(middle) > 1) {
            lower = middle;
        } else {
            upper = middle;
        }
    }

    return (lower + upper) / 2;
}

export function combineCharacteristicAndToll(
    homogeneous,
    toll,
    base
) {
    const tollBase =
        exponentialBase(toll);

    if (
        tollBase != null &&
        approximatelyEqual(
            tollBase,
            base
        )
    ) {
        return multiplyOrders([
            variableOrder("n"),
            toll
        ]);
    }

    return sumOrders([
        homogeneous,
        toll
    ]);
}

function exponentialBase(order) {
    if (
        !order.known ||
        order.terms.length !== 1 ||
        order.terms[0]
            .specialFactors
            .length !== 1
    ) {
        return null;
    }

    const [factor] =
        order.terms[0]
            .specialFactors;

    return (
        factor.type ===
            "exponential" &&
        Number.isFinite(factor.base)
    )
        ? factor.base
        : null;
}

export function rounded(value) {
    const nearestInteger =
        Math.round(value);

    if (
        approximatelyEqual(
            value,
            nearestInteger
        )
    ) {
        return nearestInteger;
    }

    return Number(
        value.toFixed(6)
    );
}

export function approximatelyEqual(
    left,
    right
) {
    return Math.abs(
        left - right
    ) < EPSILON;
}
