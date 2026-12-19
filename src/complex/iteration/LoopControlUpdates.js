import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { areCostExpressionsEquivalent } from "../algebra/CostExpressionCanonicalizer.js";
import { IterationProgression } from "./IterationAnalysis.js";
import { IterationPathOutcome } from "./IterationPathAnalysis.js";
import {
    StandardLibrarySymbolicEffect,
    getStandardLibraryDefinition
} from "../../standard-library/StandardLibraryCatalog.js";
import {
    COMPARISON_INVERSE,
    normalizeCondition,
    identifierName,
    unwrapGroup,
    collectWrittenNames,
    collectIdentifierNames
} from "./LoopControlVariables.js";
import { executeControlPaths, pathAnalysisFromExecution } from "./LoopBodyPathAnalysis.js";
import {
    affineUpdateFromExpression,
    affineForVariable,
    classifyAffineUpdate,
    describeAffineUpdate,
    equivalentAffineUpdate,
    approximatelyUpdateEqual,
    additiveUpdate,
    multiplicativeUpdate
} from "./LoopAffineUpdate.js";
import { numericValue } from "./LoopCostValues.js";
import { createControlUpdateFunction } from "./IntegerProgression.js";

function analyzeControlUpdates(
    body,
    variables,
    resolver,
    condition,
    loopCondition = null
) {
    const execution = executeControlPaths(body, variables, resolver, loopCondition);

    let pathAnalysis =
        pathAnalysisFromExecution(
            execution
        );

    if (execution.overflow) {
        return updateFailure(
            "CLRS_ITERATION_UPDATE_PATH_LIMIT",
            "La cantidad de caminos de actualización supera el límite de análisis seguro.",
            { pathAnalysis }
        );
    }

    // Una lectura o una escritura interna opaca no es un camino imposible.
    // Ignorarlo probaría el progreso usando sólo las ramas favorables.
    if (execution.paths.some(path => !path.valid && path.feasible !== false)) {
        return updateFailure(
            "CLRS_ITERATION_UPDATE_PATH_INCOMPLETE",
            "Un camino factible tiene un efecto desconocido sobre el control.",
            { pathAnalysis }
        );
    }

    const paths =
        execution.paths.filter(
            path =>
                path.valid &&
                path.feasible !== false &&
                path.outcome ===
                    IterationPathOutcome
                        .CONTINUE
        );

    if (paths.length === 0) {
        return {
            ok: true,
            exitsOnly: true,
            transforms: [],
            dependencies:
                new Set(),
            pathAnalysis
        };
    }

    if (
        paths.some(path =>
            !variables.some(variable =>
                path.updated.has(
                    variable
                )
            )
        )
    ) {
        return updateFailure(
            "CLRS_ITERATION_UPDATE_PATH_INCOMPLETE",
            "Existe al menos un camino del ciclo que no actualiza sus variables de control.",
            { pathAnalysis }
        );
    }

    const transforms = [];
    const dependencies = new Set();

    for (const path of paths) {
        const transform = {};

        for (const variable of variables) {
            const expression =
                path.resolver.get(
                    variable
                );
            const affine =
                affineUpdateFromExpression(
                    expression,
                    variables
                );

            if (affine == null) {
                const written = collectWrittenNames(body);
                const origins = path.origins.get(variable) ?? [];
                if ([...origins].some(name => !variables.includes(name) && written.has(name))) {
                    return updateFailure(
                        "CLRS_ITERATION_STEP_MUTATED",
                        "El valor utilizado para actualizar la variable de control cambia dentro del ciclo.",
                        { pathAnalysis }
                    );
                }
                return updateFailure(
                    "CLRS_ITERATION_UPDATE_NOT_FOUND",
                    "No se pudo obtener un efecto simbólico constante para las actualizaciones del ciclo.",
                    { pathAnalysis }
                );
            }

            const variableUpdate =
                affineForVariable(
                    affine,
                    variable,
                    variables
                );

            transform[variable] =
                variableUpdate == null
                    ? null
                    : {
                        ...variableUpdate,
                        expression
                    };

            if (
                transform[variable] ==
                null
            ) {
                return updateFailure(
                    "CLRS_ITERATION_UPDATE_UNSUPPORTED",
                    "Una actualización mezcla varias variables de control de forma no resoluble.",
                    { pathAnalysis }
                );
            }

            for (
                const dependency
                of path.origins.get(
                    variable
                ) ?? []
            ) {
                if (
                    !variables.includes(
                        dependency
                    )
                ) {
                    dependencies.add(
                        dependency
                    );
                }
            }
        }

        transforms.push(transform);
        path.transitions = variables.map(
            variable => ({
                variable,
                ...describeAffineUpdate(
                    transform[variable]
                )
            })
        );
    }

    if (
        transforms.some(transform =>
            Object.values(transform)
                .some(update =>
                    update.absolute &&
                    !absoluteUpdateIsSafe(
                        classifyAffineUpdate(
                            update
                        ),
                        condition,
                        resolver
                    )
                )
        )
    ) {
        return updateFailure(
            "CLRS_ITERATION_UPDATE_UNSUPPORTED",
            "No se pudo demostrar que el valor absoluto conserva la dirección de la actualización.",
            { pathAnalysis }
        );
    }

    pathAnalysis =
        pathAnalysisFromExecution(
            execution
        );

    return {
        ok: true,
        transforms,
        dependencies,
        pathAnalysis,
        pathTransitions:
            paths.map((path, index) => ({
                path,
                transform:
                    transforms[index]
            }))
    };
}

function analyzeRelativeControl(
    node,
    resolver
) {
    const expression =
        unwrapGroup(
            node.condition
        );

    if (
        expression?.type !==
            NodeTypes.BINARY_EXPRESSION ||
        !Object.hasOwn(
            COMPARISON_INVERSE,
            expression.operator
        )
    ) {
        return null;
    }

    const left =
        identifierName(
            unwrapGroup(
                expression.left
            )
        );
    const right =
        identifierName(
            unwrapGroup(
                expression.right
            )
        );

    if (
        left == null ||
        right == null ||
        left === right
    ) {
        return null;
    }

    const condition = {
        operator:
            expression.operator,
        bound: expression.right
    };
    const result =
        analyzeControlUpdates(
            node.body,
            [left, right],
            resolver,
            condition,
            node.condition
        );

    if (!result.ok) {
        return null;
    }

    if (result.exitsOnly) {
        return null;
    }

    const alternatives = [];

    for (const transform of result.transforms) {
        const leftUpdate =
            transform[left];
        const rightUpdate =
            transform[right];

        if (
            !isPureAdditive(
                leftUpdate
            ) ||
            !isPureAdditive(
                rightUpdate
            )
        ) {
            return null;
        }

        alternatives.push({
            scale: 1,
            offset:
                leftUpdate.offset -
                rightUpdate.offset,
            rounded:
                leftUpdate.rounded ||
                rightUpdate.rounded,
            absolute:
                leftUpdate.absolute ||
                rightUpdate.absolute
        });
    }

    const collapsed =
        collapseUpdateAlternatives(
            alternatives,
            expression.operator
        );

    if (!collapsed.ok) {
        return null;
    }

    return {
        variable: left,
        condition,
        update:
            collapsed.update,
        dependencies:
            result.dependencies,
        movingBoundNames:
            new Set([right]),
        updateExact:
            collapsed.exact,
        updateBoundKind:
            collapsed.boundKind,
        pathAnalysis:
            result.pathAnalysis,
        updates:
            collapsed.updates.map(
                update => ({
                    ...update,
                    variables:
                        Object.freeze([
                            left,
                            right
                        ])
                })
            )
    };
}

function collapseUpdateAlternatives(
    transforms,
    operator
) {
    const classified =
        transforms.map(
            classifyAffineUpdate
        );

    if (classified.some(update =>
        update == null
    )) {
        return updateFailure(
            "CLRS_ITERATION_UPDATE_PATH_INCOMPLETE",
            "Existe un camino que no produce avance en la variable de control."
        );
    }

    const updates =
        transforms.map(
            describeAffineUpdate
        );
    const first = transforms[0];
    const equivalent =
        transforms.every(transform =>
            equivalentAffineUpdate(
                transform,
                first
            )
        );

    if (equivalent) {
        return {
            ok: true,
            update: classified[0],
            exact:
                transforms.every(
                    transform =>
                        !transform.rounded
                ),
            boundKind: "tight",
            updates
        };
    }

    if (
        classified.every(update =>
            update.progression ===
                IterationProgression.ADDITIVE
        ) &&
        classified.every(update =>
            progressionMatches(
                operator,
                update
            )
        )
    ) {
        const ascending =
            classified[0].amount > 0;
        const amount =
            ascending
                ? Math.min(
                    ...classified.map(
                        update =>
                            update.amount
                    )
                )
                : Math.max(
                    ...classified.map(
                        update =>
                            update.amount
                    )
                );

        return {
            ok: true,
            update:
                additiveUpdate(amount),
            exact: false,
            boundKind: "upper",
            updates
        };
    }

    if (
        classified.every(update =>
            update.progression ===
                IterationProgression
                    .MULTIPLICATIVE
        ) &&
        classified.every(update =>
            progressionMatches(
                operator,
                update
            )
        )
    ) {
        const ascending =
            classified[0].factor > 1;
        const factor =
            ascending
                ? Math.min(
                    ...classified.map(
                        update =>
                            update.factor
                    )
                )
                : Math.max(
                    ...classified.map(
                        update =>
                            update.factor
                    )
                );

        return {
            ok: true,
            update:
                multiplicativeUpdate(
                    factor
                ),
            exact: false,
            boundKind: "upper",
            updates
        };
    }

    return updateFailure(
        "CLRS_ITERATION_UPDATE_CONFLICT",
        "Los caminos del ciclo aplican actualizaciones con progresiones incompatibles."
    );
}

function collapsePiecewiseEquality({
    pathTransitions,
    variable,
    condition,
    resolver
}) {
    if (
        condition.operator !== "!=" ||
        !Array.isArray(pathTransitions) ||
        pathTransitions.length === 0
    ) {
        return null;
    }

    const bound = resolver.resolve(
        condition.bound
    );
    const variableExpression =
        Cost.symbol(variable);
    const classified = [];

    for (const item of pathTransitions) {
        const affine =
            item.transform?.[variable];
        const update =
            classifyAffineUpdate(affine);

        if (
            update?.progression !==
                IterationProgression.ADDITIVE ||
            Math.abs(update.amount) !== 1
        ) {
            return null;
        }

        const direction = update.amount > 0
            ? "below"
            : "above";

        if (
            !pathProvesRelativeDirection(
                item.path,
                variableExpression,
                bound,
                direction
            )
        ) {
            return null;
        }

        classified.push(update);
    }

    return {
        ok: true,
        update: {
            progression:
                IterationProgression.ADDITIVE,
            amount: 1,
            piecewise: true,
            directions: Object.freeze([
                ...new Set(
                    classified.map(update =>
                        update.amount
                    )
                )
            ])
        },
        exact: true,
        boundKind: "tight",
        updates:
            pathTransitions.flatMap(item =>
                item.path.transitions ?? []
            )
    };
}

function pathProvesRelativeDirection(
    path,
    variable,
    bound,
    direction
) {
    const relations = (path.guards ?? [])
        .map(guard =>
            normalizedGuardRelation(
                guard,
                variable,
                bound
            )
        )
        .filter(Boolean);
    const excludesEquality =
        relations.includes("!=");

    if (direction === "below") {
        return relations.includes("<") ||
            (
                relations.includes("<=") &&
                excludesEquality
            );
    }

    return relations.includes(">") ||
        (
            relations.includes(">=") &&
            excludesEquality
        );
}

function normalizedGuardRelation(
    guard,
    variable,
    bound
) {
    const leftControl =
        areCostExpressionsEquivalent(
            guard.left,
            variable
        );
    const rightControl =
        areCostExpressionsEquivalent(
            guard.right,
            variable
        );
    const leftBound =
        areCostExpressionsEquivalent(
            guard.left,
            bound
        );
    const rightBound =
        areCostExpressionsEquivalent(
            guard.right,
            bound
        );

    if (
        leftControl &&
        rightBound
    ) {
        return guard.truth
            ? guard.operator
            : negateComparison(
                guard.operator
            );
    }

    if (
        rightControl &&
        leftBound
    ) {
        const inverted =
            COMPARISON_INVERSE[
                guard.operator
            ];

        return guard.truth
            ? inverted
            : negateComparison(inverted);
    }

    return null;
}

function negateComparison(operator) {
    return {
        "<": ">=",
        "<=": ">",
        ">": "<=",
        ">=": "<",
        "=": "!=",
        "!=": "="
    }[operator] ?? null;
}

function isPureAdditive(update) {
    return approximatelyUpdateEqual(
        update.scale,
        1
    );
}

function updateDiscovery(
    candidate,
    code = null,
    message = null,
    pathAnalysis = null
) {
    return {
        candidate,
        code,
        message,
        pathAnalysis:
            candidate?.pathAnalysis ??
            pathAnalysis
    };
}

function updateFailure(
    code,
    message,
    details = {}
) {
    return {
        ok: false,
        code,
        message,
        ...details
    };
}

function progressionMatches(
    operator,
    update
) {
    if (
        update.progression ===
        IterationProgression.ADDITIVE
    ) {
        return (
            (
                update.amount > 0 &&
                (
                    operator === "<" ||
                    operator === "<="
                )
            ) ||
            (
                update.amount < 0 &&
                (
                    operator === ">" ||
                    operator === ">="
                )
            )
        );
    }

    if (
        update.progression ===
        IterationProgression.AFFINE
    ) {
        return (
            (
                update.scale > 1 &&
                update.offset >= 0 &&
                (
                    operator === "<" ||
                    operator === "<="
                )
            ) ||
            (
                update.scale > 0 &&
                update.scale < 1 &&
                (
                    operator === ">" ||
                    operator === ">="
                )
            )
        );
    }

    return (
        (
            update.factor > 1 &&
            (
                operator === "<" ||
                operator === "<="
            )
        ) ||
        (
            update.factor > 0 &&
            update.factor < 1 &&
            (
                operator === ">" ||
                operator === ">="
            )
        )
    );
}

function unwrapStandardUpdate(node) {
    let expression =
        unwrapGroup(node);
    let absolute = false;

    while (
        expression?.type ===
            NodeTypes.FUNCTION_CALL &&
        expression.arguments?.length === 1
    ) {
        const definition =
            getStandardLibraryDefinition(
                expression.identifier
                    ?.name
            );
        const effect =
            definition
                ?.symbolicEffect.kind;

        if (
            effect !==
                StandardLibrarySymbolicEffect
                    .ROUNDING &&
            effect !==
                StandardLibrarySymbolicEffect
                    .ABSOLUTE
        ) {
            break;
        }

        absolute =
            absolute ||
            effect ===
                StandardLibrarySymbolicEffect
                    .ABSOLUTE;
        expression =
            unwrapGroup(
                expression.arguments[0]
            );
    }

    return {
        expression,
        absolute
    };
}

function absoluteUpdateIsSafe(
    update,
    condition,
    resolver
) {
    if (
        condition == null ||
        (
            condition.operator !== ">" &&
            condition.operator !== ">="
        )
    ) {
        return false;
    }

    const bound =
        numericValue(
            resolver.resolve(
                condition.bound
            )
        );

    if (
        bound == null ||
        bound < 0
    ) {
        return false;
    }

    if (
        update.progression ===
        IterationProgression
            .MULTIPLICATIVE
    ) {
        return (
            update.factor > 0 &&
            update.factor < 1
        );
    }

    return (
        update.progression ===
            IterationProgression
                .ADDITIVE &&
        update.amount < 0 &&
        bound >=
            Math.abs(
                update.amount
            )
    );
}

export function findWhileControl(node, resolver) {
    const conditionVariables =
        collectIdentifierNames(
            node.condition
        );
    const relative =
        analyzeRelativeControl(
            node,
            resolver
        );

    if (relative != null) {
        return updateDiscovery(
            relative
        );
    }

    const analyzed = [];
    let failure = null;

    for (const variable of conditionVariables) {
        const condition =
            normalizeCondition(
                node.condition,
                variable
            );

        if (condition == null) {
            continue;
        }

        const result =
            analyzeControlUpdates(
                node.body,
                [variable],
                resolver,
                condition,
                node.condition
            );

        if (!result.ok) {
            failure ??= result;
            continue;
        }

        if (result.exitsOnly) {
            continue;
        }

        let collapsed =
            collapseUpdateAlternatives(
                result.transforms.map(
                    transform =>
                        transform[variable]
                ),
                condition.operator
            );

        if (!collapsed.ok) {
            collapsed =
                collapsePiecewiseEquality({
                    pathTransitions:
                        result.pathTransitions,
                    variable,
                    condition,
                    resolver
                }) ?? collapsed;
        }

        if (!collapsed.ok) {
            failure ??= {
                ...collapsed,
                pathAnalysis:
                    result.pathAnalysis
            };
            continue;
        }

        const variableUpdates =
            result.transforms.map(
                transform =>
                    transform[variable]
            );

        analyzed.push({
            variable,
            condition,
            update:
                collapsed.update,
            dependencies:
                result.dependencies,
            movingBoundNames:
                new Set(),
            updateExact:
                collapsed.exact,
            updateBoundKind:
                collapsed.boundKind,
            pathAnalysis:
                result.pathAnalysis,
            updates:
                collapsed.updates,
            rounded:
                variableUpdates.some(
                    update =>
                        update.rounded
                ),
            controlUpdate:
                createControlUpdateFunction(
                    variableUpdates.map(
                        update =>
                            update.expression
                    ),
                    variable
                )
        });
    }

    const matching =
        analyzed.filter(candidate =>
            progressionMatches(
                candidate.condition
                    .operator,
                candidate.update
            )
        );

    if (analyzed.length === 1) {
        return updateDiscovery(
            analyzed[0]
        );
    }

    if (matching.length === 1) {
        return updateDiscovery(
            matching[0]
        );
    }

    return updateDiscovery(
        null,
        failure?.code ??
            "CLRS_ITERATION_UPDATE_NOT_FOUND",
        failure?.message ??
            "No se encontró una actualización garantizada para la variable de control.",
        failure?.pathAnalysis ?? null
    );
}

export function parseUpdate(
    expression,
    variable,
    resolver,
    condition = null
) {
    const normalized =
        unwrapStandardUpdate(
            expression
        );
    const update =
        normalized.expression;

    if (
        update?.type !==
        NodeTypes.BINARY_EXPRESSION
    ) {
        return null;
    }

    const leftIsControl =
        identifierName(
            unwrapGroup(
                update.left
            )
        ) === variable;
    const rightIsControl =
        identifierName(
            unwrapGroup(
                update.right
            )
        ) === variable;

    if (
        leftIsControl ===
        rightIsControl
    ) {
        return null;
    }

    const operandNode =
        leftIsControl
            ? update.right
            : update.left;
    const operand =
        numericValue(
            resolver.resolve(
                operandNode
            )
        );

    if (
        operand == null ||
        !Number.isFinite(operand)
    ) {
        return null;
    }

    let parsed = null;

    if (update.operator === "+") {
        parsed = additiveUpdate(
            operand
        );
    }

    if (
        parsed == null &&
        update.operator === "-" &&
        leftIsControl
    ) {
        parsed = additiveUpdate(
            -operand
        );
    }

    if (update.operator === "*") {
        parsed = multiplicativeUpdate(
            operand
        );
    }

    if (
        parsed == null &&
        update.operator === "/" &&
        leftIsControl &&
        operand !== 0
    ) {
        parsed = multiplicativeUpdate(
            1 / operand
        );
    }

    if (
        parsed == null ||
        (
            normalized.absolute &&
            !absoluteUpdateIsSafe(
                parsed,
                condition,
                resolver
            )
        )
    ) {
        return null;
    }

    return parsed;
}
