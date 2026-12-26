import { logicalValue } from "../ir/ExpressionEvaluation.js";
import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { areCostExpressionsEquivalent } from "../algebra/CostExpressionCanonicalizer.js";
import { PointMoment, programPoint } from "../algebra/InternalNameMark.js";
import { denotesDefiniteValue } from "../abstract-domain/index.js";
import { createIterationPathAnalysis, IterationPathOutcome } from "./IterationPathAnalysis.js";
import {
    identifierName,
    unwrapGroup,
    collectIdentifierNames,
    collectWrittenNames
} from "./LoopControlVariables.js";
import { numericValue } from "./LoopCostValues.js";

const MAX_UPDATE_PATHS = 64;

function executeSymbolicPaths(
    statements,
    initialPaths,
    controlNames
) {
    let paths = initialPaths;

    for (const statement of statements) {
        const next = [];

        for (const path of paths) {
            next.push(
                ...executeSymbolicStatement(
                    statement,
                    path,
                    controlNames
                )
            );
        }

        if (
            next.length > MAX_UPDATE_PATHS ||
            next.some(path =>
                path.overflow
            )
        ) {
            return {
                paths: [],
                overflow: true
            };
        }

        paths = next;
    }

    return {
        paths,
        overflow: false
    };
}

function executeSymbolicStatement(
    statement,
    path,
    controlNames
) {
    if (
        !path.valid ||
        path.outcome !==
            IterationPathOutcome
                .CONTINUE
    ) {
        return [path];
    }

    if (
        statement.type ===
            NodeTypes.RETURN_STATEMENT
    ) {
        path.outcome =
            IterationPathOutcome.RETURN;
        path.exitLocation =
            statement.location ?? null;

        return [path];
    }

    if (
        statement.type ===
            NodeTypes.ASSIGNMENT
    ) {
        const name =
            identifierName(
                statement.left
            );

        if (name == null) {
            return [path];
        }

        path.origins.set(
            name,
            resolvePathOrigins(
                statement.right,
                path.origins
            )
        );
        path.resolver.assign(
            name,
            statement.right
        );

        if (controlNames.has(name)) {
            path.updated.add(name);
            path.locations.push(
                statement.location
            );
        }

        return [path];
    }

    if (
        statement.type ===
            NodeTypes.READ_STATEMENT
    ) {
        for (
            const target
            of statement.identifiers ?? []
        ) {
            const name =
                identifierName(target);

            if (name == null) {
                continue;
            }

            path.resolver.defineUnknown(
                name,
                programPoint(target)
            );
            path.origins.set(
                name,
                new Set([name])
            );

            if (controlNames.has(name)) {
                path.valid = false;
            }
        }

        return [path];
    }

    if (
        statement.type ===
            NodeTypes.IF_STATEMENT
    ) {
        const branches =
            feasibleIfBlocks(
                statement,
                path.resolver
            );

        return branches.flatMap(branch => {
            const branchPath =
                cloneSymbolicPath(path);

            for (const assumption of branch.assumptions) {
                const guard = createPathGuard(
                    assumption.condition,
                    assumption.truth,
                    branchPath.resolver
                );

                if (guard != null) {
                    branchPath.guards.push(
                        guard
                    );
                }

                branchPath.resolver.assume(
                    assumption.condition,
                    assumption.truth
                );
            }

            if (
                !branchPath.resolver
                    .isReachable()
            ) {
                branchPath.valid = false;
                branchPath.feasible = false;
                return [branchPath];
            }

            if (branch.block == null) {
                return [branchPath];
            }

            const execution =
                executeSymbolicPaths(
                branch.block.statements,
                [branchPath],
                controlNames
                );

            return execution.overflow
                ? [{
                    ...branchPath,
                    valid: false,
                    overflow: true
                }]
                : execution.paths;
        });
    }

    if (
        statement.type ===
            NodeTypes.WHILE_STATEMENT ||
        statement.type ===
            NodeTypes.FOR_STATEMENT
    ) {
        const writes =
            collectWrittenNames(
                statement
            );

        for (const name of writes) {
            path.resolver.defineUnknown(name, programPoint(statement, PointMoment.EXIT));
            path.origins.delete(name);

            if (controlNames.has(name)) {
                path.valid = false;
            }
        }
    }

    return [path];
}

function cloneSymbolicPath(path) {
    return {
        resolver: path.resolver.clone(),
        origins:
            new Map(
                [...path.origins.entries()]
                    .map(([name, origins]) => [
                        name,
                        new Set(origins)
                    ])
            ),
        updated:
            new Set(path.updated),
        locations:
            [...path.locations],
        guards:
            [...(path.guards ?? [])],
        transitions:
            [...(path.transitions ?? [])],
        outcome: path.outcome,
        feasible:
            path.feasible !== false,
        exitLocation:
            path.exitLocation ?? null,
        valid: path.valid
    };
}

function feasibleIfBlocks(
    statement,
    resolver
) {
    const branches = [
        {
            condition:
                statement.condition,
            block:
                statement.thenBlock
        },
        ...(statement.elseIfBranches ?? [])
            .map(branch => ({
                condition:
                    branch.condition,
                block: branch.block
            }))
    ];
    const feasible = [];
    const previous = [];
    let fallthrough = true;

    for (const branch of branches) {
        if (!fallthrough) {
            break;
        }

        const branchResolver =
            resolver.clone();

        for (const condition of previous) {
            branchResolver.assume(
                condition,
                false
            );
        }

        const value =
            evaluateBooleanCondition(
                branch.condition,
                branchResolver
            );

        if (value !== false) {
            feasible.push({
                block: branch.block,
                assumptions: [
                    ...previous.map(
                        condition => ({
                            condition,
                            truth: false
                        })
                    ),
                    {
                        condition:
                            branch.condition,
                        truth: true
                    }
                ]
            });
        }

        if (value === true) {
            fallthrough = false;
        }


        previous.push(
            branch.condition
        );
    }

    if (fallthrough) {
        feasible.push({
            block:
                statement.elseBlock ??
                null,
            assumptions:
                previous.map(condition => ({
                    condition,
                    truth: false
                }))
        });
    }

    return feasible;
}

function createPathGuard(
    node,
    truth,
    resolver
) {
    const expression = unwrapGroup(node);

    if (
        expression?.type !==
            NodeTypes.BINARY_EXPRESSION ||
        ![
            "<",
            "<=",
            ">",
            ">=",
            "==",
            "!="
        ].includes(expression.operator)
    ) {
        return null;
    }

    return {
        operator: expression.operator,
        left: resolver.resolve(
            expression.left
        ),
        right: resolver.resolve(
            expression.right
        ),
        truth,
        location:
            expression.location ??
            node.location ?? null
    };
}

function evaluateNumericComparison(
    left,
    right,
    operator
) {
    switch (operator) {
        case "<":
            return left < right;
        case "<=":
            return left <= right;
        case ">":
            return left > right;
        case ">=":
            return left >= right;
        case "==":
            return left === right;
        case "!=":
            return left !== right;
        default:
            return null;
    }
}

function resolvePathOrigins(
    expression,
    origins
) {
    const resolved = new Set();

    for (
        const name
        of collectIdentifierNames(
            expression
        )
    ) {
        if (origins.has(name)) {
            for (
                const origin
                of origins.get(name)
            ) {
                resolved.add(origin);
            }
        } else {
            resolved.add(name);
        }
    }

    return resolved;
}

// Un hecho de entrada sobre una variable escrita en el cuerpo no es por
// sí solo un invariante de la cabecera. Las asignaciones de la vuelta
// vuelven a definir los temporales en el orden del programa.
function recurrentResolver(body, resolver) {
    const initial = resolver.clone();
    initial.enterLoop(collectWrittenNames(body), programPoint(body));
    return initial;
}

export function analyzeBodyPaths(body, resolver) {
    const repeated = bodyPathsFrom(body, recurrentResolver(body, resolver));
    if (repeated.hasEarlyExit && !repeated.allPathsExit) {
        const first = bodyPathsFrom(body, resolver.clone());
        if (first.allPathsExit) return first;
    }
    return repeated;
}

function bodyPathsFrom(body, resolver) {
    const execution =
        executeSymbolicPaths(
            body?.statements ?? [],
            [{
                resolver,
                origins: new Map(),
                updated: new Set(),
                locations: [],
                guards: [],
                outcome:
                    IterationPathOutcome
                        .CONTINUE,
                feasible: true,
                valid: true
            }],
            new Set()
        );

    return pathAnalysisFromExecution(
        execution
    );
}

export function executeControlPaths(body, variables, resolver, loopCondition) {
    const initialResolver =
        recurrentResolver(body, resolver);
    const initialOrigins =
        new Map();

    for (const variable of variables) {
        initialResolver.define(
            variable,
            Cost.symbol(variable),
            {
                dependencies:
                    [variable],
                source:
                    "loop-control"
            }
        );
        initialOrigins.set(
            variable,
            new Set([variable])
        );
    }

    const initialGuards = [];

    if (loopCondition != null) {
        const guard = createPathGuard(
            loopCondition,
            true,
            initialResolver
        );

        if (guard != null) {
            initialGuards.push(guard);
        }

        initialResolver.assume(
            loopCondition,
            true
        );
    }

    return executeSymbolicPaths(
            body?.statements ?? [],
            [{
                resolver:
                    initialResolver,
                origins:
                    initialOrigins,
                updated: new Set(),
                locations: [],
                guards: initialGuards,
                outcome:
                    IterationPathOutcome
                        .CONTINUE,
                feasible: true,
                valid: true
            }],
            new Set(variables)
        );
}

export function evaluateBooleanCondition(
    node,
    resolver
) {
    const expression = unwrapGroup(node);
    const abstract =
        resolver.evaluateCondition?.(
            expression
        );

    if (abstract != null) {
        return abstract;
    }

    if (
        expression?.type ===
            NodeTypes.BOOLEAN_LITERAL
    ) {
        return expression.value ===
            "TRUE";
    }

    if (
        expression?.type ===
            NodeTypes.LOGICAL_NOT
    ) {
        const value =
            evaluateBooleanCondition(
                expression.operand,
                resolver
            );

        return value == null
            ? null
            : !value;
    }

    if (
        expression?.type ===
            NodeTypes.LOGICAL_EXPRESSION
    ) {
        return logicalValue(expression.operator,
            evaluateBooleanCondition(expression.left, resolver),
            () => evaluateBooleanCondition(expression.right, resolver));
    }

    if (
        expression?.type ===
            NodeTypes.BINARY_EXPRESSION &&
        [
            "<",
            "<=",
            ">",
            ">=",
            "==",
            "!="
        ].includes(expression.operator)
    ) {
        const left =
            resolver.resolve(
                expression.left
            );
        const right =
            resolver.resolve(
                expression.right
            );
        const numericLeft =
            numericValue(left);
        const numericRight =
            numericValue(right);

        if (
            numericLeft != null &&
            numericRight != null
        ) {
            return evaluateNumericComparison(
                numericLeft,
                numericRight,
                expression.operator
            );
        }

        if (
            expression.operator === "==" ||
            expression.operator === "!="
        ) {
            const equivalent =
                denotesDefiniteValue(left) &&
                denotesDefiniteValue(right) &&
                areCostExpressionsEquivalent(
                    left,
                    right
                );

            return expression.operator === "=="
                ? equivalent || null
                : equivalent
                    ? false
                    : null;
        }

        return null;
    }

    const numeric =
        numericValue(
            resolver.resolve(
                expression
            )
        );

    return numeric == null
        ? null
        : Boolean(numeric);
}

export function pathAnalysisFromExecution(
    execution
) {
    return createIterationPathAnalysis({
        overflow: execution.overflow,
        paths:
            execution.paths.map(
                (path, id) => ({
                    id,
                    outcome:
                        path.valid
                            ? path.outcome
                            : IterationPathOutcome
                                .UNKNOWN,
                    feasible:
                        path.feasible !== false,
                    updatedNames:
                        [...path.updated],
                    guards:
                        path.guards ?? [],
                    transitions:
                        path.transitions ?? [],
                    locations:
                        path.locations,
                    exitLocation:
                        path.exitLocation ??
                        null
                })
            )
    });
}
