import { MEASURE_NAME } from "../algebra/MeasureName.js";
import {
    asCeiling,
    createUnknownOrder,
    exponentialOrder,
    logarithmicOrder,
    minimumOrders,
    sumOrders,
    variableOrder,
    withOrderMetadata
} from "../asymptotic/AsymptoticOrder.js";
import { AdvancedRecurrenceSolver } from "./AdvancedRecurrenceSolver.js";
import { measuredParameters, parameterMovements, tollOfAllLevels } from "./LevelToll.js";
import { createRecurrenceAnalysis, RecurrenceAnalysisStatus } from "./RecurrenceAnalysis.js";
import { RecurrenceExtractor } from "./RecurrenceExtractor.js";
import {
    commonCharacteristic,
    measureParameter,
    polynomialDegree,
    solution,
    solveCertifiedTree,
    solveExclusiveForms,
    solveVariableSplit
} from "./RecurrenceShapes.js";
import { dependsOnlyOnMeasure, solveByParts, splitToll } from "./RecurrenceToll.js";
import {
    accumulateToll,
    approximatelyEqual,
    combineCharacteristicAndToll,
    numericConstant,
    rounded,
    solveCharacteristicBase,
    solveDivisionExponent,
    solvePolynomialToll
} from "./TollAccumulation.js";
import { costOfAnySmallLevel, costOfBases, costOfSmallLevels, numberOfEnds } from "./FinalLevels.js";

/** Llamadas de una alternativa, con su coeficiente si es una constante distinta de 0. */
function callTerms({ code, terms }) {
    return code != null
        ? []
        : terms
            .map(term => ({ ...term, constant: numericConstant(term.coefficient) }))
            .filter(({ constant }) => constant !== 0);
}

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
            // Clasifica un trabajo contando también los niveles pequeños.
            classifySmall = null,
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
        const isFloor = lowerBound || scenario === "lower";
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

        const extreme = isFloor ? "best" : scenario;
        const descent = soundness?.descent;
        // Lo que cuesta al menos un camino se resuelve con las llamadas de ese camino.
        const proven = lowerBound ? null : solveCertifiedTree(soundness, recursiveForms, extreme)
            ?? solveExclusiveForms(forms, isFloor ? classify : classifySmall ?? classify, descent, extreme);
        const solutions = proven ? [proven] :
            descent && extreme === "best" && !lowerBound
                ? [solution(createUnknownOrder("CLRS_RECURRENCE_BRANCH_UNPROVEN",
                    "No se verificó el costo local de todas las ramas exclusivas."))]
                : this.solveForms(forms, {
                    classify,
                    classifySmall: isFloor ? null : classifySmall,
                    isFloor,
                    measure,
                    parameters,
                    parametersBehind,
                    costOf,
                    constants,
                    onlySmallBases: soundness?.guardSeparatesBase === true
                });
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
                solutions.map(({ order: part, boundKind }) =>
                    boundKind === "upper" ? asCeiling(part) : part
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
        const boundKind = order.known ? order.boundKind : "tight";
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

    /**
     * Lo más que cuestan los niveles de medida pequeña, con sus casos base: ahí puede
     * tomarse cualquier rama de `worst`, pero las llamadas son las de `expression`.
     */
    solveSmallLevels(expression, worst, { functionName, classifySmall, measure }) {
        const [taken, any] = [expression, worst].map(equation =>
            this.extractor.extract(equation, functionName, { recursiveNames: new Set([functionName]) })
        );
        const ends = this.endsOf(taken.map(callTerms), measure);

        return sumOrders(any.map(form => form.code != null
            ? createUnknownOrder(form.code, form.message)
            : costOfAnySmallLevel(classifySmall(form.toll), ends)
        ));
    }

    endsOf(terms, measure) {
        return numberOfEnds(terms.filter(calls => calls.length > 0).map(calls => ({
            total: calls.every(({ constant }) => constant != null)
                ? calls.reduce((total, { constant }) => total + constant, 0)
                : null,
            solve: toll => this.solveTerms(calls, toll, measure).order
        })));
    }

    /** Cada alternativa con lo que añaden los niveles pequeños (ver FinalLevels.js). */
    solveForms(forms, options) {
        const { classifySmall, isFloor, measure, onlySmallBases } = options;
        const terms = forms.map(callTerms);
        const ends = this.endsOf(terms, measure);
        const isBase = (form, index) => form.code == null && terms[index].length === 0;
        const bases = forms.filter(isBase).map(form => {
            const { order, above } = this.tollOf(form.toll, terms.flat(), options);

            return above ? asCeiling(order) : order;
        });
        const baseCosts = costOfBases(bases, ends, { onlySmall: onlySmallBases, isFloor })
            .map(order => solution(order, "base-case", { boundKind: order.boundKind }))
            .values();

        return forms.map((form, index) => {
            if (form.code != null) {
                return solution(createUnknownOrder(form.code, form.message));
            }

            if (isBase(form, index)) {
                return baseCosts.next().value;
            }

            const { work, solved } = this.solveForm(form.toll, terms[index], options);
            const added = solved.order.known && classifySmall != null
                ? costOfSmallLevels(work, classifySmall(form.toll), ends)
                : null;

            return added == null ? solved : {
                ...solved,
                order: sumOrders([solved.order, added]),
                boundKind: "upper",
                bestLower: null,
                linearPartition: false
            };
        });
    }

    /** Trabajo que acota al de todos los niveles. */
    tollOf(toll, terms, { classify, measure, parameters = [], parametersBehind = name => [name], costOf, constants }) {
        const [first] = terms;

        return tollOfAllLevels(
            toll,
            first == null ? new Map() : parameterMovements([{
                name: first.call.name,
                parameters,
                measure,
                calls: terms.map(({ call }) => ({ callee: call.name, args: call.args }))
            }]).get(first.call.name),
            { classify, parametersBehind, measured: measuredParameters(measure), costOf, constants }
        );
    }

    /** @returns {{ work: object, solved: object }} Trabajo de un nivel y solución. */
    solveForm(toll, terms, options) {
        const { measure } = options;
        const { order: work, above } = this.tollOf(toll, terms, options);
        const parts = work.known ? splitToll(work) : null;

        if (work.known && parts == null) {
            return {
                work,
                solved: solution(
                    createUnknownOrder(
                        "CLRS_RECURRENCE_ARGUMENT_UNSUPPORTED",
                        "El trabajo de cada nivel combina la medida de la recursión con otra magnitud."
                    )
                )
            };
        }

        if (parts != null && !dependsOnlyOnMeasure(parts)) {
            return {
                work,
                solved: {
                    ...solution(work),
                    ...solveByParts(parts, item => this.solveTerms(terms, item, measure), above)
                }
            };
        }

        const solved = this.solveTerms(terms, work, measure);

        return {
            work,
            solved: above && solved.order.known
                ? {
                    ...solved,
                    order: asCeiling(solved.order),
                    boundKind: "upper",
                    bestLower: null,
                    linearPartition: false
                }
                : solved
        };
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
