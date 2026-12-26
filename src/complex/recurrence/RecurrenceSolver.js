import { enumerationOrder } from "./EnumerationTree.js";
import {
    CostExpressionKind
} from "../algebra/CostExpression.js";
import {
    constantOrder,
    createUnknownOrder,
    exponentialOrder,
    logarithmicOrder,
    minimumOrders,
    multiplyOrders,
    polylogarithmicOrder,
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
import { isCostUnit } from "../algebra/CostUnit.js";
import { MEASURE_NAME } from "../algebra/MeasureName.js";
import { dependsOnlyOnMeasure, solveByParts, splitToll } from "./RecurrenceToll.js";
import { measuredParameters, parameterMovements, tollOfAllLevels } from "./LevelToll.js";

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
            scenario = "worst",
            // La expresión es un mínimo entre caminos: se resuelve lo que
            // cuesta al menos cualquiera de ellos.
            lowerBound = false,
            parametersBehind = name => [name],
            costOf,
            constants
        }
    ) {
        const parameters = (expression.left?.args ?? []).map(argument => argument.name);
        const options = { recursiveNames, resolveRelation };
        const forms = lowerBound
            ? this.extractor.extractLowerBound(expression, functionName, {
                ...options,
                alwaysRecursive: soundness?.guardSeparatesBase === true
            })
            : this.extractor.extract(expression, functionName, options);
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

        const descent = soundness?.descent;
        const proven = solveCertifiedTree(soundness, recursiveForms, scenario)
            ?? solveExclusiveForms(forms, classify, descent, scenario);
        const solutions = proven ? [proven] :
            descent && scenario === "best"
                ? [solution(createUnknownOrder("CLRS_RECURRENCE_BRANCH_UNPROVEN",
                    "No se verificó el costo local de todas las ramas exclusivas."))]
                : forms.map(form => this.solveForm(form, classify, measure, {
                    parameters,
                    parametersBehind,
                    costOf,
                    constants
                }));
        if (soundness?.partitionCandidate && recursiveForms.length === 1 &&
            solutions.every(part => part.order.known && (part.method === "base-case"
                ? polynomialDegree(part.order) === 0 : part.linearPartition))) {
            const index = forms.indexOf(recursiveForms[0]);
            solutions[index] = solution(variableOrder(MEASURE_NAME), "conserved-split", {
                evidence: [
                    "Las dos partes conservan el tamaño salvo una constante y cada llamada cuesta Θ(1).",
                    "El árbol binario completo tiene Θ(n) nodos para cualquier posición admisible del pivote."
                ]
            });
        }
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
        // Entre alternativas, sólo el mínimo de sus cotas inferiores es
        // universal. Una salida temprana a escala impide utilizarlo.
        const bestLowers = solutions
            .filter(candidate => candidate.method !== "base-case")
            .map(candidate => candidate.bestLower);
        const bestLower =
            soundness?.guardSeparatesBase !== false && bestLowers.length && bestLowers.every(Boolean)
                ? minimumOrders(bestLowers)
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
        measure = null,
        { parameters = [], parametersBehind = name => [name], costOf, constants } = {}
    ) {
        if (form.code != null) {
            return solution(
                createUnknownOrder(
                    form.code,
                    form.message
                )
            );
        }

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
                classify(form.toll),
                "base-case"
            );
        }

        const name = terms[0].call.name;
        const { order: work, above } = tollOfAllLevels(
            form.toll,
            parameterMovements([{
                name,
                parameters,
                measure,
                calls: terms.map(({ call }) => ({ callee: call.name, args: call.args }))
            }]).get(name),
            { classify, parametersBehind, measured: measuredParameters(measure), costOf, constants }
        );
        const parts = work.known ? splitToll(work) : null;

        if (work.known && parts == null) {
            return solution(
                createUnknownOrder(
                    "CLRS_RECURRENCE_ARGUMENT_UNSUPPORTED",
                    "El trabajo de cada nivel combina la medida de la recursión con otra magnitud."
                )
            );
        }

        if (parts != null && !dependsOnlyOnMeasure(parts)) {
            return {
                ...solution(work),
                ...solveByParts(parts, item => this.solveTerms(terms, item, measure), above)
            };
        }

        const solved = this.solveTerms(terms, work, measure);

        return above && solved.order.known
            ? {
                ...solved,
                order: withOrderMetadata(solved.order, { boundKind: "upper" }),
                boundKind: "upper",
                bestLower: null,
                linearPartition: false
            }
            : solved;
    }

    /** Recurrencia cuyo trabajo por nivel sólo depende de la medida. */
    solveTerms(terms, toll, measure) {
        if (measure?.kind === "joint" && terms.length === 1 &&
            terms[0].relation.kind === "joint" && terms[0].constant === 1 &&
            toll.known && polynomialDegree(toll) === 0) {
            return solution(variableOrder(MEASURE_NAME), "joint-descent", {
                evidence: ["Cada paso cuesta una constante y reduce la medida conjunta entre dos constantes positivas."]
            });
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
                    logarithmicOrder(MEASURE_NAME),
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
                rounded(base),
                MEASURE_NAME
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
 * Las medidas suman n - c, con c >= 0 fijo, para todo pivote admisible.
 * Con trabajo local n^d log^p(n), el reparto extremo acota por arriba
 * por O(n^(d+1) log^p(n)). Un árbol equilibrado da la cota inferior:
 * Ω(n) si d=0, Ω(n log^(p+1)(n)) si d=1 y Ω(n^d log^p(n)) si d>1.
 * Sin testigos no se afirma que se alcancen esos repartos. Si d=p=0
 * la conservación del tamaño basta para cerrar ambas cotas.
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
        Number.isSafeInteger(expected.constant - constant) && constant <= expected.constant &&
        terms.every(term =>
            Math.abs(Math.abs(term.relation.next.coefficients[split] ?? 0) - 1) < 1e-9
        );
    const profile = polynomialLogProfile(toll);
    const degree = profile?.polynomial;
    const logs = profile?.logarithmic;
    if (!complementary || !Number.isSafeInteger(degree) || degree < 0 ||
        !Number.isSafeInteger(logs) || logs < 0) return null;

    const n = variableOrder(MEASURE_NAME);
    const worst = withOrderMetadata(
        polylogarithmicOrder(MEASURE_NAME, degree + 1, logs),
        { boundKind: "upper" }
    );
    const best = degree === 0 ? n :
        polylogarithmicOrder(MEASURE_NAME, degree, logs + (degree === 1 ? 1 : 0));

    return solution(
        worst,
        "variable-split",
        {
            boundKind: "upper",
            linearPartition: degree === 0 && logs === 0,
            bestLower:
                (toll.boundKind ?? "tight") === "tight" ? best : n,
            evidence: [
                "Las dos llamadas recursivas reciben partes complementarias del problema para cualquier pivote.",
                "El peor reparto es el más desigual: toda ejecución cuesta a lo más el orden del extremo.",
                "El mejor reparto es el equilibrado: toda ejecución cuesta al menos el orden del equilibrio."
            ]
        }
    );
}

// La prueba estructural cubre tanto los nodos internos como las hojas.
// No sumar a ese resultado el máximo sintáctico de las ramas.
function solveCertifiedTree(soundness, recursiveForms, scenario) {
    if (soundness?.enumeration) {
        return solution(enumerationOrder(soundness.enumeration), "enumeration-tree", {
            evidence: soundness.evidence
        });
    }
    const pair = soundness?.euclidean;
    if (!pair || recursiveForms.length !== 1) return null;
    const best = scenario === "best";
    return solution(best ? constantOrder() : logarithmicOrder(MEASURE_NAME), "lame", {
        evidence: [
            "El valor absoluto del divisor baja al menos a la mitad cada dos pasos (Lamé).",
            best ? pair.cheap : pair.costly
        ]
    });
}

// No se suman alternativas excluyentes. Toda rama no terminal debe
// realizar exactamente una llamada, con trabajo local de orden constante.
function solveExclusiveForms(forms, classify, descent, scenario) {
    if (!descent || forms.some(form => form.code != null ||
        (form.recursive && (form.terms.length !== 1 || numericConstant(form.terms[0].coefficient) !== 1)) ||
        polynomialDegree(classify(form.toll)) !== 0)) return null;
    const linear = variableOrder(MEASURE_NAME);
    const logarithmic = logarithmicOrder(MEASURE_NAME);
    switch (descent) {
        case "bounded-steps":
            return solution(linear, descent, {
                evidence: ["Cada rama resta entre dos constantes positivas; todos los recorridos son lineales."]
            });
        case "bounded-ratios":
            return solution(logarithmic, descent, {
                evidence: ["Todos los cocientes están separados de cero y de uno; la profundidad es logarítmica."]
            });
        case "stable-selector":
            return solution(scenario === "best" ? logarithmic : linear, descent, {
                evidence: ["El parámetro de selección se conserva. Un valor permite repetir la división y otro, repetir la resta."]
            });
        case "periodic-descent":
            return solution(logarithmic, descent, {
                evidence: ["La resta invierte la paridad: en dos niveles hay al menos una división por un factor fijo."]
            });
        case "mixed-envelope":
            return solution(withOrderMetadata(linear, { boundKind: "upper" }), descent, {
                boundKind: "upper",
                bestLower: logarithmic,
                evidence: ["No se demostró un selector estable. La profundidad queda entre la división y el descenso aditivo."]
            });
        default:
            return null;
    }
}

function polynomialDegree(order) {
    if (!order.known) return null;
    if (order.terms.length !== 1) {
        return null;
    }

    const [term] = order.terms;
    const powers = Object.entries(term.polynomial ?? {});

    if (
        (term.specialFactors?.length ?? 0) > 0 ||
        Object.keys(term.logarithmic ?? {}).length > 0 ||
        powers.length > 1 ||
        (powers.length === 1 && powers[0][0] !== MEASURE_NAME)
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
        linearPartition: options.linearPartition === true,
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
            return isCostUnit(expression)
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
            MEASURE_NAME,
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
        MEASURE_NAME,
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
                name !== MEASURE_NAME
        ) ||
        logarithmicNames.some(
            name =>
                name !== MEASURE_NAME
        )
    ) {
        return null;
    }

    return {
        polynomial:
            term.polynomial[MEASURE_NAME] ?? 0,
        logarithmic:
            term.logarithmic[MEASURE_NAME] ?? 0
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
        variableOrder(MEASURE_NAME),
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
            variableOrder(MEASURE_NAME),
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
