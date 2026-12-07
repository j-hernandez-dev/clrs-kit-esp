import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { SymbolicValueResolver } from "../iteration/SymbolicValueResolver.js";
import { addAffine, affineFromCostExpression, scaleAffine } from "./AffineExpression.js";

const EPSILON = 1e-9;

export const RecurrencePathScale =
    Object.freeze({
        UNBOUNDED: "unbounded",
        BOUNDARY: "boundary",
        UNKNOWN: "unknown"
    });

export function classifyPathScale(
    constraints = [],
    measure = null,
    options = {}
) {
    if (measure?.affine == null) {
        return RecurrencePathScale.UNKNOWN;
    }

    if (constraints.length === 0) {
        return options.recursive === true
            ? RecurrencePathScale.UNBOUNDED
            : RecurrencePathScale.UNKNOWN;
    }

    let related = false;
    let unknownRelated = false;

    for (
        const constraint
        of effectivePathConstraints(
            constraints,
            options.recursive === true
        )
    ) {
        const classification =
            classifyConstraintAtScale(
                constraint,
                measure,
                options.loopScaleFacts
            );

        if (!classification.related) {
            continue;
        }

        related = true;

        if (classification.possible === false) {
            return RecurrencePathScale.BOUNDARY;
        }

        if (!classification.understood) {
            unknownRelated = true;
        }
    }

    if (unknownRelated) {
        return RecurrencePathScale.UNKNOWN;
    }

    return related
        ? RecurrencePathScale.UNBOUNDED
        : RecurrencePathScale.UNKNOWN;
}

export function hasEffectiveMeasureGuard(
    constraints = [],
    measure = null
) {
    if (measure?.affine == null) {
        return false;
    }

    return constraints.some(constraint =>
        outcomeRequiresMeasureBoundary(
            constraint?.condition,
            Boolean(constraint?.truth),
            measure
        )
    );
}

function classifyConstraintAtScale(
    constraint,
    measure,
    loopScaleFacts = null
) {
    const condition = loopScaleFacts?.has(
        constraint?.condition
    )
        ? definiteCondition(
            loopScaleFacts.get(
                constraint.condition
            ),
            true
        )
        : conditionPossibilitiesAtScale(
            constraint?.condition,
            measure
        );
    const truth = Boolean(
        constraint?.truth
    );
    const possible = truth
        ? condition.canTrue
        : condition.canFalse;
    const oppositePossible = truth
        ? condition.canFalse
        : condition.canTrue;

    return {
        related: condition.related,
        possible,
        understood:
            condition.understood,
        value: !possible
            ? false
            : oppositePossible
                ? null
                : true
    };
}

function outcomeRequiresMeasureBoundary(
    node,
    truth,
    measure
) {
    if (node?.type === NodeTypes.LOGICAL_NOT) {
        return outcomeRequiresMeasureBoundary(
            node.operand,
            !truth,
            measure
        );
    }

    if (node?.type === NodeTypes.LOGICAL_EXPRESSION) {
        const left =
            outcomeRequiresMeasureBoundary(
                node.left,
                truth,
                measure
            );
        const right =
            outcomeRequiresMeasureBoundary(
                node.right,
                truth,
                measure
            );

        if (node.operator === "&&") {
            return truth
                ? left || right
                : left && right;
        }

        if (node.operator === "||") {
            return truth
                ? left && right
                : left || right;
        }

        return false;
    }

    const classification = conditionAtScale(
        node,
        measure
    );

    return (
        classification.related &&
        classification.value != null &&
        classification.value === truth
    );
}

function conditionPossibilitiesAtScale(
    node,
    measure,
    resolver = null
) {
    if (node?.type === NodeTypes.LOGICAL_NOT) {
        const operand =
            conditionPossibilitiesAtScale(
                node.operand,
                measure,
                resolver
            );

        return {
            related: operand.related,
            understood: operand.understood,
            canTrue: operand.canFalse,
            canFalse: operand.canTrue
        };
    }

    if (node?.type === NodeTypes.LOGICAL_EXPRESSION) {
        const left =
            conditionPossibilitiesAtScale(
                node.left,
                measure,
                resolver
            );
        const right =
            conditionPossibilitiesAtScale(
                node.right,
                measure,
                resolver
            );

        if (node.operator === "&&") {
            return {
                related:
                    left.related || right.related,
                understood:
                    left.understood &&
                    right.understood,
                canTrue:
                    left.canTrue &&
                    right.canTrue,
                canFalse:
                    left.canFalse ||
                    right.canFalse
            };
        }

        if (node.operator === "||") {
            return {
                related:
                    left.related || right.related,
                understood:
                    left.understood &&
                    right.understood,
                canTrue:
                    left.canTrue ||
                    right.canTrue,
                canFalse:
                    left.canFalse &&
                    right.canFalse
            };
        }

        return unknownCondition(
            left.related || right.related
        );
    }

    const residue = residueConditionAtScale(
        node,
        measure,
        resolver
    );

    if (residue != null) {
        return residue;
    }

    const classification = conditionAtScale(
        node,
        measure,
        resolver
    );

    if (classification.value == null) {
        return classification.related
            ? unknownCondition(true)
            : {
                related: false,
                understood: true,
                canTrue: true,
                canFalse: true
            };
    }

    return definiteCondition(
        classification.value,
        classification.related
    );
}

/**
 * `(m + b) % c == d` con c >= 2 y 0 <= d < c, enteros: tanto la igualdad como
 * su negación se cumplen para medidas m arbitrariamente grandes (cada residuo
 * se repite cada c valores). Una guarda de paridad no acota la recursión.
 */
function residueConditionAtScale(
    node,
    measure,
    resolver
) {
    if (
        node?.type !== NodeTypes.BINARY_EXPRESSION ||
        (node.operator !== "==" && node.operator !== "!=") ||
        measure?.affine == null
    ) {
        return null;
    }

    const [modulo, residue] =
        node.left?.type === NodeTypes.BINARY_EXPRESSION &&
        node.left.operator === "%"
            ? [node.left, node.right]
            : node.right?.type === NodeTypes.BINARY_EXPRESSION &&
                node.right.operator === "%"
                ? [node.right, node.left]
                : [null, null];

    if (modulo == null) {
        return null;
    }

    const dividend = affineFromAst(modulo.left, resolver);
    const divisor = constantFromAst(modulo.right, resolver);
    const value = constantFromAst(residue, resolver);
    const relation = dividend == null
        ? null
        : proportionalToMeasure(dividend, measure.affine);

    if (
        relation == null ||
        Math.abs(relation.scale - 1) >= EPSILON ||
        !Number.isInteger(normalizeZero(relation.offset)) ||
        !Number.isInteger(divisor) ||
        divisor < 2 ||
        !Number.isInteger(value) ||
        value < 0 ||
        value >= divisor
    ) {
        return null;
    }

    return {
        related: true,
        understood: true,
        canTrue: true,
        canFalse: true
    };
}

function constantFromAst(node, resolver) {
    const affine = affineFromAst(node, resolver);

    return affine != null &&
        Object.values(affine.coefficients).every(coefficient =>
            Math.abs(coefficient) < EPSILON
        )
        ? normalizeZero(affine.constant)
        : null;
}

function definiteCondition(value, related) {
    return {
        related,
        understood: true,
        canTrue: value === true,
        canFalse: value === false
    };
}

function unknownCondition(related) {
    return {
        related,
        understood: false,
        canTrue: true,
        canFalse: true
    };
}

export function pathBoundaryKind(
    constraints,
    measure,
    loopScaleFacts
) {
    const kinds = constraints.flatMap(
        constraint => {
            const classification =
                classifyConstraintAtScale(
                    constraint,
                    measure,
                    loopScaleFacts
                );

            if (
                !classification.related
            ) {
                return [];
            }

            return [
                measureBoundaryKind(
                    constraint.condition,
                    measure
                )
            ];
        }
    );

    if (kinds.includes("threshold")) {
        return "threshold";
    }

    return kinds.includes("equality")
        ? "equality"
        : "unknown";
}

export function isBoundaryCompatible(
    basePaths,
    transitions,
    measure = null
) {
    if (
        basePaths.some(path =>
            path.boundaryKind ===
                "threshold"
        )
    ) {
        return true;
    }

    const equalityBoundary =
        basePaths.some(path =>
            path.boundaryKind ===
                "equality"
        );

    if (!equalityBoundary) {
        return false;
    }

    if (transitions.length === 0) {
        return false;
    }

    if (
        transitions.every(transition =>
            transition?.kind ===
                "decrement" &&
            Math.abs(
                transition.amount - 1
            ) < EPSILON
        )
    ) {
        return true;
    }

    // a % b deja |b| estrictamente menor y termina exactamente en 0.
    if (
        transitions.every(transition => transition?.kind === "euclid") &&
        equalityBoundaryValues(basePaths, measure).has(0)
    ) {
        return true;
    }

    // PISO(m / b), b > 1, lleva cualquier entero positivo a un entero menor y
    // no negativo: la medida termina exactamente en 0 sin saltarlo.
    return (
        transitions.every(transition =>
            transition?.kind === "division" &&
            transition.floor === true &&
            transition.ratio > 0 &&
            transition.ratio < 1 &&
            Math.abs(transition.offset ?? 0) < EPSILON
        ) &&
        equalityBoundaryValues(
            basePaths,
            measure
        ).has(0)
    );
}

/**
 * Valores de la medida en los que un camino base se detiene por igualdad
 * (`medida == c`).
 */
function equalityBoundaryValues(basePaths, measure) {
    const values = new Set();

    if (measure?.affine == null) {
        return values;
    }

    for (const path of basePaths) {
        if (path.boundaryKind !== "equality") {
            continue;
        }

        for (const constraint of path.constraints ?? []) {
            const condition = constraint.condition;
            const equality =
                condition?.type === NodeTypes.BINARY_EXPRESSION &&
                (
                    (condition.operator === "==" && constraint.truth) ||
                    (condition.operator === "!=" && !constraint.truth)
                );

            if (!equality) {
                continue;
            }

            const left = affineFromAst(condition.left);
            const right = affineFromAst(condition.right);

            if (left == null || right == null) {
                continue;
            }

            const relation = proportionalToMeasure(
                addAffine(left, scaleAffine(right, -1)),
                measure.affine
            );

            if (relation != null) {
                values.add(
                    normalizeZero(-relation.offset / relation.scale)
                );
            }
        }
    }

    return values;
}

function normalizeZero(value) {
    return Math.abs(value) < EPSILON ? 0 : value;
}

function measureBoundaryKind(node, measure) {
    if (node?.type === NodeTypes.LOGICAL_NOT) {
        return measureBoundaryKind(
            node.operand,
            measure
        );
    }

    if (node?.type === NodeTypes.LOGICAL_EXPRESSION) {
        const kinds = [
            measureBoundaryKind(
                node.left,
                measure
            ),
            measureBoundaryKind(
                node.right,
                measure
            )
        ];

        return kinds.includes("threshold")
            ? "threshold"
            : kinds.includes("equality")
                ? "equality"
                : "unknown";
    }

    const classification = conditionAtScale(
        node,
        measure
    );

    if (!classification.related) {
        return "unknown";
    }

    return node?.type ===
        NodeTypes.BINARY_EXPRESSION &&
        (node.operator === "==" ||
            node.operator === "!=")
        ? "equality"
        : "threshold";
}

export function isBoundaryAlternative(
    constraints,
    recursiveSites,
    measure
) {
    if (measure?.affine == null) {
        return false;
    }

    return constraints.some(baseConstraint =>
        recursiveSites.some(site =>
            site.constraints.some(
                recursiveConstraint =>
                    recursiveConstraint
                        .condition ===
                        baseConstraint.condition &&
                    Boolean(
                        recursiveConstraint.truth
                    ) !==
                        Boolean(
                            baseConstraint.truth
                        ) &&
                    outcomeRequiresMeasureBoundary(
                        recursiveConstraint
                            .condition,
                        Boolean(
                            recursiveConstraint
                                .truth
                        ),
                        measure
                    )
            )
        )
    );
}

function conditionAtScale(
    node,
    measure,
    resolver = null
) {
    if (node?.type === NodeTypes.LOGICAL_NOT) {
        const operand = conditionAtScale(
            node.operand,
            measure,
            resolver
        );

        return {
            related: operand.related,
            value:
                operand.value == null
                    ? null
                    : !operand.value
        };
    }

    if (node?.type === NodeTypes.LOGICAL_EXPRESSION) {
        const left = conditionAtScale(
            node.left,
            measure,
            resolver
        );
        const right = conditionAtScale(
            node.right,
            measure,
            resolver
        );

        return {
            related:
                left.related || right.related,
            value: logicalValue(
                node.operator,
                left.value,
                right.value
            )
        };
    }

    if (
        node?.type !==
            NodeTypes.BINARY_EXPRESSION ||
        !isComparison(node.operator)
    ) {
        return {
            related: false,
            value: null
        };
    }

    const left = affineFromAst(
        node.left,
        resolver
    );
    const right = affineFromAst(
        node.right,
        resolver
    );

    if (left == null || right == null) {
        return {
            related:
                mentionsOnlyMeasure(
                    node,
                    measure
                ),
            value: null
        };
    }

    const difference = addAffine(
        left,
        scaleAffine(right, -1)
    );
    const relation = proportionalToMeasure(
        difference,
        measure.affine
    );

    if (relation == null) {
        return {
            related:
                mentionsOnlyMeasure(
                    node,
                    measure
                ),
            value: null
        };
    }

    const sign = Math.sign(relation.scale);

    return {
        related: true,
        value: comparisonAtInfinity(
            node.operator,
            sign
        )
    };
}

function affineFromAst(node, resolver = null) {
    if (node == null) {
        return null;
    }

    const activeResolver =
        resolver ??
        new SymbolicValueResolver();
    const expression =
        activeResolver.resolve(node);

    return affineFromCostExpression(
        expression
    );
}

function effectivePathConstraints(
    constraints,
    recursive
) {
    if (!recursive) {
        return constraints;
    }

    const truths = new Map();

    for (const constraint of constraints) {
        const values = truths.get(
            constraint.condition
        ) ?? new Set();

        values.add(Boolean(constraint.truth));
        truths.set(constraint.condition, values);
    }

    return constraints.filter(constraint => {
        const values = truths.get(
            constraint.condition
        );

        return !(
            values?.size === 2 &&
            constraint.truth === false
        );
    });
}

export function collectLoopScaleFacts(
    functionNode,
    measure
) {
    const facts = new WeakMap();

    if (
        functionNode == null ||
        measure?.affine == null
    ) {
        return facts;
    }

    visitStatements(
        functionNode.body?.statements ?? [],
        statement => {
            if (
                statement.type !==
                    NodeTypes.FOR_STATEMENT ||
                statement.initializer
                    ?.left?.type !==
                    NodeTypes.IDENTIFIER
            ) {
                return;
            }

            const resolver =
                new SymbolicValueResolver();

            resolver.assign(
                statement.initializer.left.name,
                statement.initializer.right
            );
            const condition = conditionAtScale(
                statement.condition,
                measure,
                resolver
            );

            if (
                condition.related &&
                condition.value != null
            ) {
                facts.set(
                    statement.condition,
                    condition.value
                );
            }
        }
    );

    return facts;
}

function visitStatements(statements, visitor) {
    for (const statement of statements ?? []) {
        visitor(statement);

        if (statement.type === NodeTypes.IF_STATEMENT) {
            visitStatements(
                statement.thenBlock?.statements,
                visitor
            );
            for (
                const branch
                of statement.elseIfBranches ?? []
            ) {
                visitStatements(
                    branch.block?.statements,
                    visitor
                );
            }
            visitStatements(
                statement.elseBlock?.statements,
                visitor
            );
        } else if (
            statement.type ===
                NodeTypes.FOR_STATEMENT ||
            statement.type ===
                NodeTypes.WHILE_STATEMENT
        ) {
            visitStatements(
                statement.body?.statements,
                visitor
            );
        }
    }
}

function proportionalToMeasure(
    expression,
    measure
) {
    const names = new Set([
        ...Object.keys(expression.coefficients),
        ...Object.keys(measure.coefficients)
    ]);
    let scale = null;

    for (const name of names) {
        const current =
            measure.coefficients[name] ?? 0;
        const candidate =
            expression.coefficients[name] ?? 0;

        if (Math.abs(current) < EPSILON) {
            if (Math.abs(candidate) >= EPSILON) {
                return null;
            }

            continue;
        }

        const next = candidate / current;

        if (
            scale != null &&
            Math.abs(scale - next) >= EPSILON
        ) {
            return null;
        }

        scale = next;
    }

    if (scale == null || Math.abs(scale) < EPSILON) {
        return null;
    }

    return {
        scale,
        offset:
            expression.constant -
            scale * measure.constant
    };
}

function comparisonAtInfinity(operator, sign) {
    switch (operator) {
        case ">":
        case ">=":
            return sign > 0;
        case "<":
        case "<=":
            return sign < 0;
        case "==":
            return false;
        case "!=":
            return true;
        default:
            return null;
    }
}

function logicalValue(operator, left, right) {
    if (operator === "&&") {
        if (left === false || right === false) {
            return false;
        }

        return left === true && right === true
            ? true
            : null;
    }

    if (operator === "||") {
        if (left === true || right === true) {
            return true;
        }

        return left === false && right === false
            ? false
            : null;
    }

    return null;
}

function isComparison(operator) {
    return [
        "<",
        "<=",
        ">",
        ">=",
        "==",
        "!="
    ].includes(operator);
}

function mentionsOnlyMeasure(node, measure) {
    const names = new Set(
        Object.keys(
            measure?.affine
                ?.coefficients ?? {}
        )
    );

    const identifiers = collectIdentifiers(node);

    return (
        identifiers.length > 0 &&
        identifiers.every(name =>
            names.has(name)
        )
    );
}

function collectIdentifiers(node, result = []) {
    if (node == null || typeof node !== "object") {
        return result;
    }

    if (node.type === NodeTypes.IDENTIFIER) {
        result.push(node.name);
        return result;
    }

    // `A[i]` es un dato: su valor no depende de la medida aunque el índice
    // sí (`A[i] != A[j]` puede valer o no con cualquier tamaño).
    if (node.type === NodeTypes.ACCESS) {
        result.push(`${node.identifier?.name ?? "?"}[]`);
        return result;
    }

    for (const [key, value] of Object.entries(node)) {
        if (key === "location" || key === "identifier") {
            continue;
        }

        if (Array.isArray(value)) {
            value.forEach(item =>
                collectIdentifiers(item, result)
            );
        } else {
            collectIdentifiers(value, result);
        }
    }

    return result;
}
