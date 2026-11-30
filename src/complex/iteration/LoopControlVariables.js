import { NodeTypes } from "../../ast/core/NodeTypes.js";

export const COMPARISON_INVERSE =
    Object.freeze({
        "<": ">",
        "<=": ">=",
        ">": "<",
        ">=": "<=",
        "!=": "!="
    });


export function normalizeCondition(
    condition,
    variable
) {
    const expression =
        unwrapGroup(condition);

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

    const leftIsControl =
        identifierName(
            unwrapGroup(
                expression.left
            )
        ) === variable;
    const rightIsControl =
        identifierName(
            unwrapGroup(
                expression.right
            )
        ) === variable;

    if (
        leftIsControl ===
        rightIsControl
    ) {
        return null;
    }

    const bound =
        leftIsControl
            ? expression.right
            : expression.left;

    if (
        collectIdentifierNames(
            bound
        ).has(variable)
    ) {
        return null;
    }

    return {
        operator:
            leftIsControl
                ? expression.operator
                : COMPARISON_INVERSE[
                    expression.operator
                ],
        bound
    };
}

export function boundChanges(
    bound,
    writtenNames,
    ignoredName = null,
    ignoredNames = new Set()
) {
    for (
        const name
        of collectIdentifierNames(bound)
    ) {
        if (
            name !== ignoredName &&
            !ignoredNames.has(name) &&
            writtenNames.has(name)
        ) {
            return true;
        }
    }

    return false;
}

export function dependenciesChange(
    dependencies,
    writtenNames,
    variable
) {
    for (const name of dependencies) {
        if (
            name !== variable &&
            writtenNames.has(name)
        ) {
            return true;
        }
    }

    return false;
}

export function identifierName(node) {
    return (
        node?.type ===
            NodeTypes.IDENTIFIER
            ? node.name
            : null
    );
}

export function unwrapGroup(node) {
    let current = node;

    while (
        current?.type ===
        NodeTypes.GROUP_EXPRESSION
    ) {
        current =
            current.expression;
    }

    return current;
}

export function collectIdentifierNames(
    node,
    names = new Set()
) {
    if (
        node == null ||
        typeof node !== "object"
    ) {
        return names;
    }

    if (
        node.type ===
        NodeTypes.IDENTIFIER
    ) {
        names.add(node.name);
        return names;
    }

    for (
        const [key, value]
        of Object.entries(node)
    ) {
        if (
            key === "location" ||
            key === "type"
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

export function collectWrittenNames(
    node,
    names = new Set()
) {
    if (
        node == null ||
        typeof node !== "object"
    ) {
        return names;
    }

    if (
        node.type ===
        NodeTypes.FUNCTION_DECLARATION
    ) {
        return names;
    }

    if (
        node.type ===
        NodeTypes.ASSIGNMENT
    ) {
        const name =
            identifierName(node.left);

        if (name != null) {
            names.add(name);
        }
    }

    if (
        node.type ===
        NodeTypes.READ_STATEMENT
    ) {
        for (
            const target
            of node.identifiers ?? []
        ) {
            const name =
                identifierName(target);

            if (name != null) {
                names.add(name);
            }
        }
    }

    for (
        const [key, value]
        of Object.entries(node)
    ) {
        if (
            key === "location" ||
            key === "type"
        ) {
            continue;
        }

        if (Array.isArray(value)) {
            for (const item of value) {
                collectWrittenNames(
                    item,
                    names
                );
            }
        } else {
            collectWrittenNames(
                value,
                names
            );
        }
    }

    return names;
}
