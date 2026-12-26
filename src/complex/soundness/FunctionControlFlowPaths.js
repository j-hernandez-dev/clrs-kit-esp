import { evaluatedCalls, evaluatedEntries, staticTruth } from "../ir/ExpressionEvaluation.js";
import { NodeTypes } from "../../ast/core/NodeTypes.js";

// Conserva alcanzabilidad, guardas y salidas estructurales sin resolver recurrencias.
export function collectFunctionControlFlowPaths(node, markReachable, knownTruth) {
    const exits = [];
    const callSites = { sites: [], knownTruth, owner: node.identifier.name };
    const initial = [createPathState()];
    const continuing = processStatements(
        node.body?.statements ?? [],
        initial,
        exits,
        callSites,
        markReachable
    );

    exits.push(
        ...continuing.map(state => ({
            ...state,
            kind: "fallthrough",
            location:
                node.body?.location ??
                node.location ??
                null
        }))
    );

    return {
        name: node.identifier.name,
        node,
        exits,
        callSites: callSites.sites
    };
}

function processStatements(
    statements,
    states,
    exits,
    callSites,
    markReachable
) {
    let current = states;

    for (const statement of statements) {
        if (current.length === 0) {
            break;
        }

        markReachable(statement);
        current = processStatement(
            statement,
            current,
            exits,
            callSites,
            markReachable
        );
    }

    return deduplicateStates(current);
}

function processStatement(
    statement,
    states,
    exits,
    callSites,
    markReachable
) {
    if (
        statement.type ===
        NodeTypes.IF_STATEMENT
    ) {
        return processIf(
            statement,
            states,
            exits,
            callSites,
            markReachable
        );
    }

    if (
        statement.type ===
            NodeTypes.WHILE_STATEMENT ||
        statement.type ===
            NodeTypes.FOR_STATEMENT
    ) {
        return processLoop(
            statement,
            states,
            exits,
            callSites,
            markReachable
        );
    }

    const withCalls = addCalls(
        states,
        statement,
        callSites
    );

    if (
        statement.type !==
        NodeTypes.RETURN_STATEMENT
    ) {
        return withCalls;
    }

    exits.push(
        ...withCalls.map(state => ({
            ...state,
            kind: "return",
            location:
                statement.location ?? null
        }))
    );

    return [];
}

function processIf(
    statement,
    states,
    exits,
    callSites,
    markReachable
) {
    const branches = [
        {
            condition: statement.condition,
            block: statement.thenBlock
        },
        ...(statement.elseIfBranches ?? [])
            .map(branch => ({
                condition: branch.condition,
                block: branch.block
            }))
    ];
    const outputs = [];
    let remaining = states;

    for (const branch of branches) {
        if (remaining.length === 0) break;
        const truth = staticTruth(branch.condition, callSites.knownTruth);
        const evaluated = addCalls(
            remaining,
            branch.condition,
            callSites
        );
        const selected = truth === false ? [] : evaluated.map(state =>
            withConstraint(
                state,
                branch.condition,
                true
            )
        );

        outputs.push(
            ...processStatements(
                branch.block?.statements ?? [],
                selected,
                exits,
                callSites,
                markReachable
            )
        );
        remaining = truth === true ? [] : evaluated.map(state =>
            withConstraint(
                state,
                branch.condition,
                false
            )
        );
    }

    if (statement.elseBlock != null) {
        outputs.push(
            ...processStatements(
                statement.elseBlock.statements ?? [],
                remaining,
                exits,
                callSites,
                markReachable
            )
        );
    } else {
        outputs.push(...remaining.map(asSkip));
    }

    return deduplicateStates(outputs);
}

function processLoop(
    statement,
    states,
    exits,
    callSites,
    markReachable
) {
    const condition = statement.condition;
    const truth = staticTruth(condition, callSites.knownTruth);
    const evaluated = addCalls(
        states,
        [
            statement.initializer,
            condition,
            truth === false ? null : statement.increment
        ],
        callSites
    );
    const zeroIteration = evaluated.map(state =>
        asSkip(withConstraint(state, condition, false))
    );
    const bodyStates = truth === false ? [] : evaluated.map(state =>
        withConstraint(
            state,
            condition,
            true
        )
    );
    const afterBody = processStatements(
        statement.body?.statements ?? [],
        bodyStates,
        exits,
        callSites,
        markReachable
    ).map(state =>
        withConstraint(
            state,
            condition,
            false
        )
    );

    return deduplicateStates([
        ...zeroIteration,
        ...afterBody
    ]);
}

function addCalls(
    states,
    value,
    callSites
) {
    const calls = evaluatedCalls(value, callSites.knownTruth);

    if (calls.length === 0) {
        return states;
    }

    const recursive = calls.filter(call => call.node.identifier.name === callSites.owner);
    return states.flatMap(state => {
        const names = new Set(state.calls);
        for (const { node, guards } of calls) {
            const site = guards.reduce((path, { condition, truth }) =>
                withConstraint(path, condition, truth), state);
            callSites.sites.push({ node, name: node.identifier.name, constraints: site.constraints });
            names.add(node.identifier.name);
        }

        const current = { ...state, calls: names };
        if (!recursive.length || state.calls.has(callSites.owner) ||
            recursive.some(call => !call.guards.length)) return [current];

        // Conservar el camino sin autorreferencia. Si hay varias llamadas
        // opcionales no presuponer que alguna sea forzosa ni multiplicar rutas.
        const without = new Set(names);
        without.delete(callSites.owner);
        let path = { ...state, calls: without };
        if (recursive.length > 1) return [current, path];

        const skipped = [];
        for (const { condition, truth } of recursive[0].guards) {
            skipped.push(withConstraint(path, condition, !truth));
            path = withConstraint(path, condition, truth);
        }
        return [{ ...path, calls: names }, ...skipped];
    });
}

function createPathState() {
    return {
        calls: new Set(),
        constraints: Object.freeze([])
    };
}

/** La última condición no se cumple, y por eso el camino se salta un cuerpo. */
function asSkip(state) {
    const last = state.constraints.at(-1);

    return last?.truth !== false ? state : {
        ...state,
        constraints: Object.freeze([
            ...state.constraints.slice(0, -1),
            Object.freeze({ ...last, skips: true })
        ])
    };
}

function withConstraint(
    state,
    condition,
    truth
) {
    if (condition == null) {
        return state;
    }

    return {
        ...state,
        constraints: Object.freeze([
            ...state.constraints,
            Object.freeze({
                condition,
                truth: Boolean(truth),
                identifiers:
                    Object.freeze([
                        ...collectIdentifierNames(
                            condition
                        )
                    ].sort())
            })
        ])
    };
}

function collectIdentifierNames(
    node,
    names = new Set()
) {
    if (
        node == null ||
        typeof node !== "object"
    ) {
        return names;
    }

    if (node.type === NodeTypes.IDENTIFIER) {
        names.add(node.name);
        return names;
    }

    for (const [key, value] of evaluatedEntries(node)) {
        if (
            key === "location" ||
            key === "type" ||
            key === "identifier"
        ) {
            continue;
        }

        if (Array.isArray(value)) {
            for (const item of value) {
                collectIdentifierNames(
                    item,
                    names
                );
            }
        } else {
            collectIdentifierNames(
                value,
                names
            );
        }
    }

    return names;
}

function deduplicateStates(states) {
    const unique = new Map();

    for (const state of states) {
        const key = JSON.stringify({
            calls: [...state.calls].sort(),
            constraints:
                state.constraints.map(item => ({
                    line:
                        item.condition?.location
                            ?.startLine ?? null,
                    truth: item.truth,
                    identifiers:
                        item.identifiers
                }))
        });

        unique.set(key, state);
    }

    return [...unique.values()];
}
