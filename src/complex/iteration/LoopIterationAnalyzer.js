import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { createIterationAnalysis, IterationProgression } from "./IterationAnalysis.js";
import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { semanticGuard } from "../ir/SemanticExpression.js";
import { analyzeRelationalLoop } from "./RelationalLoopAnalysis.js";
import { analyzeRankingLoop } from "./RankingAnalysis.js";
import { euclideanLoopDivisor } from "../recurrence/EuclideanReduction.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { analyzeNonlinearLoop } from "./NonlinearLoopAnalysis.js";
import { analyzeCountingBound } from "./CountingArgument.js";
import {
    normalizeCondition,
    boundChanges,
    dependenciesChange,
    identifierName,
    collectIdentifierNames,
    collectWrittenNames
} from "./LoopControlVariables.js";
import { analyzeBodyPaths, evaluateBooleanCondition } from "./LoopBodyPathAnalysis.js";
import { findWhileControl, parseUpdate } from "./LoopControlUpdates.js";
import {
    analyzeProgression,
    analyzeRelationalInterval,
    analyzeNonlinearProgression,
    analyzeSymbolicStep,
    createKnownIteration,
    createUnknownIteration
} from "./LoopProgressionAnalysis.js";
import { StandardFunctionName as S, lengthSymbolTarget } from "../../standard-library/LibraryNames.js";
import { forLoopStep, isDescendingForLoop } from "../../ast/statements/ForNode.js";

/**
 * Un paso explícito varía durante el ciclo si usa la variable de control o
 * algo que el cuerpo escribe. Sin paso explícito (el 1 implícito), nunca.
 */
function variesDuringLoop(step, variable, bodyWrites) {
    if (step == null) {
        return false;
    }

    const names = collectIdentifierNames(step);

    return names.has(variable) ||
        [...names].some(name => bodyWrites.has(name));
}

export class LoopIterationAnalyzer {

    analyzeFor(node, resolver) {
        const variable =
            identifierName(
                node.initializer?.left
            );

        if (variable == null) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_INITIALIZER_UNSUPPORTED",
                "No se pudo identificar la variable de control del ciclo."
            );
        }

        const bodyPaths =
            analyzeBodyPaths(
                node.body,
                resolver
            );
        if (bodyPaths.allPathsExit) {
            return createKnownIteration({
                node,
                variable,
                progression:
                    IterationProgression.UNKNOWN,
                iterations:
                    Cost.constant(1),
                exact: false,
                boundKind: "upper",
                pathAnalysis: bodyPaths,
                terminationEvidence: [
                    "Todos los caminos factibles salen de la función durante la primera iteración."
                ]
            });
        }

        const condition =
            normalizeCondition(
                node.condition,
                variable
            );

        if (condition == null) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_CONDITION_UNSUPPORTED",
                "La condición del ciclo no tiene una comparación reconocible."
            );
        }

        const incrementVariable =
            identifierName(
                node.increment?.left
            );

        if (incrementVariable !== variable) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_INCREMENT_MISMATCH",
                "El incremento no modifica la variable de control."
            );
        }

        const bodyWrites =
            collectWrittenNames(
                node.body
            );

        if (bodyWrites.has(variable)) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_CONTROL_VARIABLE_MUTATED",
                "El cuerpo modifica la variable de control del ciclo."
            );
        }

        if (
            boundChanges(
                condition.bound,
                bodyWrites
            )
        ) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_BOUND_MUTATED",
                "El límite del ciclo cambia durante la iteración."
            );
        }

        // Un paso que cambia durante el ciclo no puede resolverse con su
        // valor de entrada: se analiza como el mientras equivalente.
        const update =
            variesDuringLoop(forLoopStep(node), variable, bodyWrites)
                ? null
                : parseUpdate(
                    node.increment.right,
                    variable,
                    resolver,
                    condition
                );

        const startValue =
            resolver.resolveAbstract(
                node.initializer.right
            );
        const boundValue =
            resolver.resolveAbstract(
                condition.bound
            );

        if (update == null && forLoopStep(node) != null) {
            const stepped = this.analyzeExplicitStep({
                node,
                variable,
                condition,
                bodyWrites,
                bodyPaths,
                resolver,
                start: startValue.expression,
                bound: boundValue.expression
            });

            if (stepped != null) {
                return stepped;
            }
        }

        return withExitFreeTightness(
            analyzeProgression({
                node,
                variable,
                condition,
                update,
                start: startValue.expression,
                bound: boundValue.expression,
                startValue,
                boundValue,
                updateExact:
                    !bodyPaths.hasEarlyExit,
                boundKind:
                    bodyPaths.hasEarlyExit
                        ? "upper"
                        : "tight",
                pathAnalysis: bodyPaths
            }),
            true
        );
    }

    /**
     * `para … paso k` con un paso que no es una constante numérica.
     *
     * - Si el ciclo no cambia el paso, se cuenta ⌊(b − a)/k⌋ + 1 con el paso
     *   simbólico: el lenguaje garantiza que es mayor que cero.
     * - Si el paso depende de la variable de control o de lo que escribe el
     *   cuerpo (`paso i`), se analiza el `mientras` equivalente, cuyo cuerpo
     *   termina con el incremento.
     */
    analyzeExplicitStep({ node, variable, condition, bodyWrites, bodyPaths, resolver, start, bound }) {
        const step = forLoopStep(node);

        if (!variesDuringLoop(step, variable, bodyWrites)) {
            return withExitFreeTightness(
                analyzeSymbolicStep({
                    node,
                    variable,
                    condition,
                    step: resolver.resolve(step),
                    descending: isDescendingForLoop(node),
                    start,
                    bound,
                    boundKind:
                        bodyPaths.hasEarlyExit
                            ? "upper"
                            : "tight",
                    pathAnalysis: bodyPaths
                }),
                true
            );
        }

        const loopResolver = resolver.clone();

        loopResolver.assign(variable, node.initializer.right);

        const equivalent = this.analyzeWhile(
            {
                type: NodeTypes.WHILE_STATEMENT,
                location: node.location,
                condition: node.condition,
                body: {
                    ...node.body,
                    statements: [...node.body.statements, node.increment]
                }
            },
            loopResolver
        );

        return equivalent.kind === "unknown"
            ? null
            : equivalent;
    }

    /**
     * Si el análisis estructural no reconoce el ciclo, se intenta con una
     * función de rango sobre todos sus caminos.
     */
    analyzeWhile(source, resolver, options = {}) {
        // Los solvers ven la misma guarda. El modelo y el costo se indexan
        // por el ciclo fuente, sin perder su cuerpo ni su ubicación.
        const condition = semanticGuard(source.condition);
        const node = condition === source.condition ? source : { ...source, condition };
        const structural = this.analyzeWhileStructure(node, resolver, options);

        if (
            structural.kind !== "unknown" ||
            NON_RANKABLE_CODES.has(structural.code)
        ) {
            return structural;
        }

        const ranking = analyzeRankingLoop(
            node,
            name => entryValue(name, resolver),
            name => resolver.getAbstract(name)?.interval ?? null,
            atom => evaluateBooleanCondition(atom, resolver)
        );

        if (ranking == null) {
            return euclideanIteration(node, resolver) ?? structural;
        }

        return createIterationAnalysis({
            ...createKnownIteration({
                node,
                variable: null,
                progression:
                    ranking.kind === "additive" ||
                    ranking.kind === "stepped"
                        ? IterationProgression.ADDITIVE
                        : IterationProgression.MULTIPLICATIVE,
                iterations: ranking.iterations,
                exact: ranking.exact,
                boundKind: ranking.exact ? "tight" : "upper",
                assumptions: ranking.assumptions,
                pathAnalysis: structural.pathAnalysis,
                terminationEvidence: [
                    ranking.composition?.evidence ?? (ranking.kind === "additive" || ranking.kind === "stepped"
                        ? "Una combinación de las holguras de la guarda baja al menos 1 en cada camino que continúa."
                        : ranking.kind === "halving"
                            ? "La holgura de la guarda queda en a lo más la mitad en cada camino que continúa."
                            : "La variable de control al menos se duplica en cada camino y la guarda la acota.")
                ],
                ranking
            }),
            exitFreeTight: ranking.exact,
            entryGuard: structural.entryGuard ?? null
        });
    }

    analyzeWhileStructure(node, resolver, options = {}) {
        const conditionValue =
            evaluateBooleanCondition(
                node.condition,
                resolver
            );
        const bodyPaths =
            analyzeBodyPaths(
                node.body,
                resolver
            );
        const bodyWrites =
            collectWrittenNames(
                node.body
            );
        const conditionChanges =
            [...collectIdentifierNames(
                node.condition
            )].some(name =>
                bodyWrites.has(name)
            );

        if (conditionValue === false) {
            return createKnownIteration({
                node,
                variable: null,
                progression:
                    IterationProgression.UNKNOWN,
                iterations:
                    Cost.constant(0),
                exact: true,
                pathAnalysis: bodyPaths,
                terminationEvidence: [
                    "La condición inicial es siempre falsa."
                ]
            });
        }

        if (bodyPaths.allPathsExit) {
            return createKnownIteration({
                node,
                variable: null,
                progression:
                    IterationProgression.UNKNOWN,
                iterations:
                    Cost.constant(1),
                exact:
                    conditionValue === true,
                boundKind:
                    conditionValue === true
                        ? "tight"
                        : "upper",
                pathAnalysis: bodyPaths,
                terminationEvidence: [
                    "Todos los caminos factibles salen de la función durante la primera iteración."
                ]
            });
        }

        if (
            conditionValue === true &&
            !conditionChanges
        ) {
            if (bodyPaths.overflow || bodyPaths.unknownPaths > 0) {
                return createUnknownIteration(
                    node,
                    bodyPaths.overflow ? "CLRS_ITERATION_UPDATE_PATH_LIMIT" : "CLRS_ITERATION_UPDATE_NOT_FOUND",
                    "No se pudo descartar una salida del ciclo en todos los caminos.",
                    null,
                    { pathAnalysis: bodyPaths }
                );
            }
            const conditional =
                bodyPaths.hasEarlyExit;
            const code =
                conditional
                    ? "CLRS_ITERATION_TERMINATION_CONDITIONAL"
                    : "CLRS_ITERATION_NON_TERMINATING";
            const message =
                conditional
                    ? "La condición del ciclo es siempre verdadera y sólo algunos caminos salen de la función."
                    : "La condición del ciclo es siempre verdadera y ningún camino factible produce una salida.";

            return createUnknownIteration(
                node,
                code,
                message,
                null,
                { pathAnalysis: bodyPaths }
            );
        }

        const relational = analyzeRelationalLoop(
            node,
            resolver
        );

        if (relational != null) {
            return analyzeRelationalInterval({
                node,
                relational,
                pathAnalysis: bodyPaths
            });
        }

        const nonlinear = analyzeNonlinearLoop(
            node,
            resolver
        );

        if (nonlinear != null) {
            const mutatedBound =
                [...collectIdentifierNames(
                    node.condition
                )].some(name =>
                    name !==
                        nonlinear.variable &&
                    bodyWrites.has(name)
                );

            if (mutatedBound) {
                return createUnknownIteration(
                    node,
                    "CLRS_ITERATION_BOUND_MUTATED",
                    "El límite de la guarda no lineal cambia durante la iteración.",
                    nonlinear.variable,
                    { pathAnalysis: bodyPaths }
                );
            }

            return analyzeNonlinearProgression({
                node,
                nonlinear,
                pathAnalysis: bodyPaths
            });
        }

        const discovery =
            findWhileControl(
                node,
                resolver
            );

        if (discovery.candidate == null) {
            const conjunction =
                this.analyzeConjunction(
                    node,
                    resolver,
                    options
                );

            if (conjunction != null) {
                return conjunction;
            }

            return withEntryGuard(
                createUnknownIteration(
                    node,
                    discovery.code,
                    discovery.message,
                    null,
                    {
                        pathAnalysis:
                            discovery
                                .pathAnalysis ??
                            bodyPaths
                    }
                ),
                conditionValue
            );
        }

        const {
            variable,
            condition,
            update,
            dependencies,
            movingBoundNames,
            updateExact,
            updateBoundKind,
            pathAnalysis,
            updates,
            controlUpdate = null,
            rounded = false
        } = discovery.candidate;

        if (
            boundChanges(
                condition.bound,
                bodyWrites,
                variable,
                movingBoundNames
            )
        ) {
            const counted = countedIteration({
                node,
                variable,
                condition,
                update,
                updateExact,
                updateBoundKind,
                pathAnalysis,
                updates,
                controlUpdate,
                rounded,
                resolver,
                functionNode: options.functionNode ?? null
            });

            if (counted != null) {
                return counted;
            }

            return createUnknownIteration(
                node,
                "CLRS_ITERATION_BOUND_MUTATED",
                "El límite del ciclo cambia durante la iteración.",
                variable,
                { pathAnalysis }
            );
        }

        if (
            dependenciesChange(
                dependencies,
                bodyWrites,
                variable
            )
        ) {
            return createUnknownIteration(
                node,
                "CLRS_ITERATION_STEP_MUTATED",
                "El valor utilizado para actualizar la variable de control cambia dentro del ciclo.",
                variable,
                { pathAnalysis }
            );
        }

        const startValue =
            resolver.getAbstract(variable);
        const boundValue =
            resolver.resolveAbstract(
                condition.bound
            );

        return analyzeProgression({
            node,
            variable,
            condition,
            update,
            start: startValue.expression,
            bound: boundValue.expression,
            startValue,
            boundValue,
            updateExact,
            boundKind:
                updateBoundKind,
            pathAnalysis,
            updates,
            controlUpdate,
            rounded
        });
    }

    /**
     * `mientras a y b y ...`: si alguno de los átomos, como guarda única,
     * tiene un número de iteraciones demostrado, el ciclo completo itera a lo
     * sumo esa cantidad, porque los demás átomos sólo pueden detenerlo antes.
     */
    analyzeConjunction(node, resolver, options = {}) {
        const atoms = conjunctionAtoms(node.condition);

        if (atoms.length < 2) {
            return null;
        }

        for (const atom of atoms) {
            const partial = this.analyzeWhile(
                {
                    ...node,
                    condition: atom
                },
                resolver,
                options
            );

            if (
                partial.kind === "unknown" ||
                partial.guard != null ||
                partial.ranking != null
            ) {
                continue;
            }

            if (atom === atoms[0]) {
                const shared = sharedControlBound(node, atoms, partial, resolver);
                if (shared) return shared;
            }

            return createIterationAnalysis({
                ...partial,
                exact: false,
                boundKind: "upper",
                exitFreeTight: false,
                guard: Object.freeze({
                    kind: "conjunction",
                    controlAtom: atom,
                    atoms: Object.freeze([...atoms]),
                    controlIterations:
                        partial.iterations,
                    controlTight:
                        partial.exitFreeTight === true
                })
            });
        }

        return null;
    }
}

/**
 * `mientras h < t` con `h` que avanza de uno en uno y `t` que sólo crece
 * pagado con marcas nuevas (ver CountingArgument.js): `t` nunca supera su
 * valor inicial más la capacidad de las marcas, así que las vueltas están
 * acotadas por ese máximo menos el inicio de `h`. Es una cota superior; si
 * un testigo no entra en ninguna rama que incrementa `t`, el límite queda
 * fijo y el conteo sin incrementos (`quiet`) es exacto.
 */
function countedIteration({
    node,
    variable,
    condition,
    update,
    updateExact,
    updateBoundKind,
    pathAnalysis,
    updates,
    controlUpdate,
    rounded,
    resolver,
    functionNode
}) {
    const boundName =
        condition.bound?.type === NodeTypes.IDENTIFIER
            ? condition.bound.name
            : null;

    if (
        boundName == null ||
        !["<", "<="].includes(condition.operator) ||
        update?.progression !== IterationProgression.ADDITIVE ||
        update.amount !== 1 ||
        updateExact !== true
    ) {
        return null;
    }

    const counting = analyzeCountingBound(functionNode, node, boundName);

    if (counting == null) {
        return null;
    }

    const startValue = resolver.getAbstract(variable);
    const progression = bound => {
        const boundValue = resolver.resolveAbstract(bound);

        return analyzeProgression({
            node,
            variable,
            condition: { ...condition, bound },
            update,
            start: startValue.expression,
            bound: boundValue.expression,
            startValue,
            boundValue,
            updateExact,
            boundKind: updateBoundKind,
            pathAnalysis,
            updates,
            controlUpdate,
            rounded
        });
    };
    const quiet = progression(condition.bound);
    const counted = progression(counting.maximum);

    if (quiet.kind === "unknown" || counted.kind === "unknown") {
        return null;
    }

    return createIterationAnalysis({
        ...counted,
        exact: false,
        boundKind: "upper",
        exitFreeTight: false,
        counting: Object.freeze({
            sites: counting.sites,
            quiet: quiet.iterations,
            quietTight: quiet.exitFreeTight === true
        }),
        assumptions: [
            ...counted.assumptions,
            `${boundName} sólo crece al marcar por primera vez una casilla de ${counting.arrays.join(", ")}: a lo sumo una vez por casilla del rango recorrido.`
        ]
    });
}

/**
 * `mientras b != 0: r = a % b; a = b; b = r`: por el teorema de Lamé, a lo
 * más log_φ(b) + 2 vueltas. Es una cota superior.
 */
function euclideanIteration(node, resolver) {
    const divisor = euclideanLoopDivisor(node);
    const start = divisor == null ? null : entryValue(divisor, resolver);

    if (start == null) {
        return null;
    }

    return createIterationAnalysis({
        ...createKnownIteration({
            node,
            variable: divisor,
            progression: IterationProgression.MULTIPLICATIVE,
            iterations: Cost.sum([
                Cost.logarithm(
                    Cost.sum([start, Cost.constant(1)]),
                    Cost.constant(1.618034)
                ),
                Cost.constant(2)
            ]),
            exact: false,
            boundKind: "upper",
            assumptions: [
                "El divisor toma valores enteros."
            ],
            terminationEvidence: [
                "Cada vuelta reemplaza (a, b) por (b, a % b): |b| decrece hasta 0.",
                "Por el teorema de Lamé, cada dos vueltas el divisor al menos se reduce a la mitad."
            ]
        }),
        exitFreeTight: false
    });
}

const NON_RANKABLE_CODES = new Set([
    "CLRS_ITERATION_NON_TERMINATING",
    "CLRS_ITERATION_TERMINATION_CONDITIONAL"
]);

/**
 * Valor de una variable (o de `Longitud(X)`) al entrar al ciclo, o `null` si no
 * se conoce.
 */
function entryValue(name, resolver) {
    const target = lengthSymbolTarget(name);
    const abstract = target == null
        ? resolver.getAbstract(name)
        : resolver.resolveAbstract({
            type: NodeTypes.FUNCTION_CALL,
            identifier: { type: NodeTypes.IDENTIFIER, name: S.LENGTH },
            arguments: [{ type: NodeTypes.IDENTIFIER, name: target }]
        });
    const expression = abstract?.expression;

    return expression == null ||
        expression.kind === CostExpressionKind.UNKNOWN
        ? null
        : expression;
}

// i < n y i < m es i < min(n, m), no un recorrido de n vueltas.
// Reutilizar la progresión con el límite conjunto: también corrige la
// trayectoria y el valor de salida, no sólo la notación del informe.
function sharedControlBound(node, atoms, first, resolver) {
    const { variable, transition, pathAnalysis } = first;
    const operator = transition?.condition.operator;
    if (!variable || !["<", "<="].includes(operator) || !first.tight ||
        first.progression !== IterationProgression.ADDITIVE || first.counting ||
        transition.update.piecewise || pathAnalysis?.hasEarlyExit) return null;

    const writes = collectWrittenNames(node.body);
    const bounds = [];
    for (const atom of atoms) {
        const relation = normalizeCondition(atom, variable);
        if (relation?.operator !== operator || boundChanges(relation.bound, writes)) return null;
        const { bound } = relation;
        // Sólo lecturas puras. No eliminar una guarda con efectos, un
        // elemento de arreglo, otra variable de control o un límite móvil.
        if (bound.type !== NodeTypes.IDENTIFIER &&
            !(bound.type === NodeTypes.FUNCTION_CALL && identifierName(bound.identifier) === S.LENGTH &&
                bound.arguments.length === 1 && bound.arguments[0].type === NodeTypes.IDENTIFIER)) return null;
        bounds.push(resolver.resolveAbstract(bound).expression);
    }
    const combined = analyzeProgression({
        node, variable, condition: { operator }, update: transition.update,
        start: transition.start, bound: Cost.minimum(bounds),
        pathAnalysis, updates: first.updates
    });
    return combined.kind === "unknown" ? null : combined;
}

function conjunctionAtoms(condition) {
    let node = condition;

    while (node?.type === NodeTypes.GROUP_EXPRESSION) {
        node = node.expression;
    }

    if (
        node?.type === NodeTypes.LOGICAL_EXPRESSION &&
        node.operator === "&&"
    ) {
        return [
            ...conjunctionAtoms(node.left),
            ...conjunctionAtoms(node.right)
        ];
    }

    return node == null ? [] : [node];
}

function withExitFreeTightness(analysis, exitFreeTight) {
    return analysis.kind === "unknown"
        ? analysis
        : createIterationAnalysis({
            ...analysis,
            exitFreeTight
        });
}

function withEntryGuard(analysis, entryGuard) {
    return entryGuard == null
        ? analysis
        : createIterationAnalysis({
            ...analysis,
            entryGuard
        });
}

// Las utilidades siguen disponibles desde el punto de entrada anterior.
export { collectIdentifierNames, collectWrittenNames } from "./LoopControlVariables.js";
