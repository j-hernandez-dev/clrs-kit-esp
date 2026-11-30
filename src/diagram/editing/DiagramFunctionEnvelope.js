import { NodeTypes } from "../../ast/core/NodeTypes.js";

export function sameFunctionEnvelope(left, right) {
    return JSON.stringify(
        functionEnvelope(left)
    ) === JSON.stringify(
        functionEnvelope(right)
    );
}

export function hasCreatedFunctionEnvelope(
    beforeAst,
    afterAst,
    identifier
) {
    const before = functionEnvelope(beforeAst);
    const after = functionEnvelope(afterAst);

    if (after.length !== before.length + 1) {
        return false;
    }

    const createdIndex = after.findIndex(
        item => item.name === identifier.trim()
    );

    if (createdIndex < 0) {
        return false;
    }

    after.splice(createdIndex, 1);

    return JSON.stringify(before) ===
        JSON.stringify(after);
}

export function hasUpdatedFunctionEnvelope(
    beforeAst,
    afterAst,
    target,
    values
) {
    const before = functionEnvelope(beforeAst);
    const after = functionEnvelope(afterAst);
    const index = target.functionIndex;

    if (
        before.length !== after.length ||
        !Number.isInteger(index) ||
        index < 0 ||
        index >= before.length
    ) {
        return false;
    }

    const rawParameters = values.parameters;
    const expectedParameters =
        rawParameters.trim() === ""
            ? []
            : rawParameters
                .split(",")
                .map(parameter =>
                    parameter
                        .trim()
                        .replace(
                            /(?:\[\])+$/u,
                            ""
                        )
                );
    const expected = before.map(
        (item, itemIndex) =>
            itemIndex === index
                ? {
                    name:
                        values.identifier.trim(),
                    parameters:
                        expectedParameters
                }
                : item
    );
    const uniqueNames = new Set(
        after.map(item => item.name)
    );

    return (
        uniqueNames.size === after.length &&
        JSON.stringify(expected) ===
            JSON.stringify(after)
    );
}

export function hasDeletedFunctionEnvelope(
    beforeAst,
    afterAst,
    target
) {
    const before = functionEnvelope(beforeAst);
    const after = functionEnvelope(afterAst);
    const index = target.functionIndex;

    if (
        before.length !== after.length + 1 ||
        !Number.isInteger(index) ||
        index < 0 ||
        index >= before.length
    ) {
        return false;
    }

    before.splice(index, 1);

    return JSON.stringify(before) ===
        JSON.stringify(after);
}

function functionEnvelope(ast) {
    return (ast?.statements ?? [])
        .filter(statement =>
            statement?.type ===
                NodeTypes.FUNCTION_DECLARATION
        )
        .map(statement => ({
            name:
                statement.identifier?.name ??
                null,
            parameters:
                (statement.parameters ?? [])
                    .map(parameter =>
                        parameter.identifier
                            ?.name ?? null
                    )
        }));
}
