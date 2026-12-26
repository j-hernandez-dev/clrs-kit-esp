import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { comparisonFor } from "../ir/SemanticExpression.js";

export { COMPARISON_INVERSE, unwrapGroup } from "../ir/SemanticExpression.js";

export function normalizeCondition(condition, variable) {
    const relation = comparisonFor(condition, variable);
    if (relation == null || collectIdentifierNames(relation.bound).has(variable)) {
        return null;
    }
    return relation;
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

const LOOP_WRITES = new WeakMap();

/** Variables que un ciclo escribe, incluida la suya si es un `para`. */
export function namesWrittenByLoop(loop) {
    if (!LOOP_WRITES.has(loop)) {
        LOOP_WRITES.set(loop, collectWrittenNames(loop));
    }

    return LOOP_WRITES.get(loop);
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
