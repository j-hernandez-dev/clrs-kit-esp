import { NodeTypes } from "../../ast/core/NodeTypes.js";

// Conserva alcanzabilidad, guardas y salidas estructurales sin resolver recurrencias.
export function collectFunctionControlFlowPaths(node, markReachable) {
    const exits = [];
    const callSites = [];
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
        callSites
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
        const evaluated = addCalls(
            remaining,
            branch.condition,
            callSites
        );
        const selected = evaluated.map(state =>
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
        remaining = evaluated.map(state =>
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
        outputs.push(...remaining);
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
    const evaluated = addCalls(
        states,
        [
            statement.initializer,
            condition,
            statement.increment
        ],
        callSites
    );
    const zeroIteration = evaluated.map(state =>
        withConstraint(
            state,
            condition,
            false
        )
    );
    const bodyStates = evaluated.map(state =>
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
    const calls = collectFunctionCalls(value);

    if (calls.length === 0) {
        return states;
    }

    return states.map(state => {
        let current = state;

        for (const call of calls) {
            callSites.push({
                node: call,
                name: call.identifier.name,
                constraints:
                    current.constraints
            });
            current = {
                ...current,
                calls: new Set([
                    ...current.calls,
                    call.identifier.name
                ])
            };
        }

        return current;
    });
}

function collectFunctionCalls(
    value,
    calls = []
) {
    if (Array.isArray(value)) {
        for (const item of value) {
            collectFunctionCalls(
                item,
                calls
            );
        }

        return calls;
    }

    if (
        value == null ||
        typeof value !== "object" ||
        value.type ===
            NodeTypes.FUNCTION_DECLARATION
    ) {
        return calls;
    }

    if (
        value.type ===
        NodeTypes.FUNCTION_CALL
    ) {
        calls.push(value);
    }

    for (const [key, child] of Object.entries(value)) {
        if (
            key === "location" ||
            key === "identifier" ||
            key === "body" ||
            key === "thenBlock" ||
            key === "elseBlock" ||
            key === "elseIfBranches"
        ) {
            continue;
        }

        collectFunctionCalls(child, calls);
    }

    return calls;
}

function createPathState() {
    return {
        calls: new Set(),
        constraints: Object.freeze([])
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

    for (const [key, value] of Object.entries(node)) {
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
