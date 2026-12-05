import { NodeTypes } from "../../ast/core/NodeTypes.js";

/**
 * Especialización de la primera vuelta de un ciclo.
 *
 * Las cotas de un cuerpo de ciclo valen para cualquier vuelta, así que no
 * saben que en la primera las variables tienen su valor inicial. Por ejemplo,
 * en
 *
 *     para i = 0 hasta n - 1
 *         para j = i + 1 hasta n - 1
 *             si A[i] == A[j]
 *                 retornar VERDAD
 *
 * el ciclo interno puede no entrar en la última vuelta del externo, pero en
 * la primera (`i = 0`) entra si `n > 1`. Con un testigo que hace verdadera la
 * comparación, la primera vuelta del externo sale de la función.
 *
 * Esta función recorre las instrucciones en orden con el contexto de la
 * primera vuelta y responde si alguna ejecución compatible con el oráculo
 * puede continuar después de ellas: devuelve `true` sólo si todas salen.
 *
 * @param {ReadonlyArray<object>} statements
 * @param {{ evaluate: (condition: object, context: object) => boolean | null }} oracle
 * @param {import("./FactContext.js").FactContext} context
 * @param {{ changedIn: (node: object) => Set<string>, isReachable: (node: object) => boolean }} helpers
 */
export function exitsOnFirstIteration(statements, oracle, context, helpers) {
    return certainlyExits(statements, oracle, context, helpers);
}

function certainlyExits(statements, oracle, initialContext, helpers) {
    let context = initialContext;

    for (const statement of statements ?? []) {
        if (!helpers.isReachable(statement)) {
            continue;
        }

        switch (statement?.type) {
            case NodeTypes.RETURN_STATEMENT:
                return true;
            case NodeTypes.ASSIGNMENT:
                context =
                    statement.left?.type === NodeTypes.IDENTIFIER
                        ? context
                            .assign(statement.left, statement.right)
                            .kill(helpers.changedIn(statement.right))
                        : context.kill(helpers.changedIn(statement));
                break;
            case NodeTypes.IF_STATEMENT:
                if (ifExits(statement, oracle, context, helpers)) {
                    return true;
                }

                context = context.kill(helpers.changedIn(statement));
                break;
            case NodeTypes.WHILE_STATEMENT:
                if (
                    oracle.evaluate(statement.condition, context) === true &&
                    certainlyExits(
                        statement.body?.statements,
                        oracle,
                        context.assume(statement.condition),
                        helpers
                    )
                ) {
                    return true;
                }

                context = context.kill(helpers.changedIn(statement));
                break;
            case NodeTypes.FOR_STATEMENT: {
                const initialized = context.assign(
                    statement.initializer?.left,
                    statement.initializer?.right
                );

                if (
                    oracle.evaluate(statement.condition, initialized) === true &&
                    certainlyExits(
                        statement.body?.statements,
                        oracle,
                        initialized.assume(statement.condition),
                        helpers
                    )
                ) {
                    return true;
                }

                context = context.kill(helpers.changedIn(statement));
                break;
            }
            default:
                context = context.kill(helpers.changedIn(statement));
                break;
        }
    }

    return false;
}

/**
 * Un `si` sale con seguridad si toda rama que el oráculo no descarta sale. Un
 * `si` sin `sino` puede no tomar ninguna rama.
 */
function ifExits(statement, oracle, context, helpers) {
    const branches = [
        [statement.condition, statement.thenBlock?.statements],
        ...(statement.elseIfBranches ?? []).map(branch => [
            branch.condition,
            branch.block?.statements
        ]),
        [null, statement.elseBlock?.statements ?? []]
    ];
    let branchContext = context;

    for (const [condition, body] of branches) {
        const truth = condition == null
            ? true
            : oracle.evaluate(condition, branchContext);

        if (truth !== false) {
            const taken = condition == null
                ? branchContext
                : branchContext.assume(condition);

            if (!certainlyExits(body, oracle, taken, helpers)) {
                return false;
            }

            if (truth === true) {
                return true;
            }
        }

        branchContext = branchContext.assume({
            type: NodeTypes.LOGICAL_NOT,
            operand: condition
        });
    }

    return true;
}
