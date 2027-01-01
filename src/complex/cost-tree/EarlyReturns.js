import { NodeTypes } from "../../ast/core/NodeTypes.js";

/**
 * `si C: ... retornar; resto` equivale a `si C: ... retornar sino: resto`:
 * el resto pasa a las ramas que no retornan. Los nodos originales se
 * conservan; el `si` sintético recuerda su origen para la alcanzabilidad.
 */
export function normalizeEarlyReturns(statements) {
    for (let index = 0; index < statements.length - 1; index++) {
        const statement = statements[index];

        if (statement?.type !== NodeTypes.IF_STATEMENT) {
            continue;
        }

        const blocks = [
            statement.thenBlock,
            ...(statement.elseIfBranches ?? []).map(branch => branch.block)
        ];

        if (!blocks.some(block => alwaysReturns(block?.statements))) {
            continue;
        }

        const rest = statements.slice(index + 1);
        const extend = block => extendBranch(block, rest, statement);

        return [
            ...statements.slice(0, index),
            {
                type: NodeTypes.IF_STATEMENT,
                condition: statement.condition,
                thenBlock: extend(statement.thenBlock),
                elseIfBranches: (statement.elseIfBranches ?? []).map(branch => ({
                    ...branch,
                    block: extend(branch.block)
                })),
                elseBlock: extend(statement.elseBlock),
                location: statement.location,
                isFree: statement.isFree,
                normalizedFrom: statement
            }
        ];
    }

    return statements;
}

/** Una rama seguida de `rest`, salvo que siempre retorne. */
function extendBranch(block, rest, statement) {
    // Sin `sino` en el código, la rama sintética no tiene una línea propia:
    // abarca las instrucciones que siguen al `si`, que conservan sus ubicaciones.
    if (block == null) {
        return {
            type: NodeTypes.BLOCK,
            statements: normalizeEarlyReturns(rest),
            location: spanOf(rest) ?? statement.location,
            implicit: true
        };
    }

    return {
        type: NodeTypes.BLOCK,
        statements: normalizeEarlyReturns(
            alwaysReturns(block.statements) ? block.statements : [...block.statements, ...rest]
        ),
        location: block.location
    };
}

function spanOf(statements) {
    const first = statements[0]?.location;
    const last = statements.at(-1)?.location;

    return first == null || last == null
        ? null
        : {
            startLine: first.startLine,
            startColumn: first.startColumn,
            endLine: last.endLine,
            endColumn: last.endColumn
        };
}

function alwaysReturns(statements) {
    const last = statements?.at?.(-1);

    if (last?.type === NodeTypes.RETURN_STATEMENT) {
        return true;
    }

    return last?.type === NodeTypes.IF_STATEMENT &&
        last.elseBlock != null &&
        alwaysReturns(last.thenBlock?.statements) &&
        (last.elseIfBranches ?? []).every(branch => alwaysReturns(branch.block?.statements)) &&
        alwaysReturns(last.elseBlock.statements);
}

/** Indica si alguna rama del condicional puede salir de la función. */
export function branchesMayReturn(statement) {
    return [
        statement.thenBlock?.statements,
        ...(statement.elseIfBranches ?? []).map(branch => branch.block?.statements),
        statement.elseBlock?.statements
    ].some(statements => containsReturn(statements ?? []));
}

/** Hay algún `retornar` en esas instrucciones. */
export function containsReturn(value) {
    if (Array.isArray(value)) {
        return value.some(containsReturn);
    }

    if (value == null || typeof value !== "object" || value.type === NodeTypes.FUNCTION_DECLARATION) {
        return false;
    }

    return value.type === NodeTypes.RETURN_STATEMENT ||
        Object.entries(value).some(([key, item]) => key !== "location" && containsReturn(item));
}
