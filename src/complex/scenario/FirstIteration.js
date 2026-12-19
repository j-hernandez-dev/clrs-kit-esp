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
 * @param {ReturnType<typeof import("./FactTransfer.js").createFactEnvironment>} environment
 */
export function exitsOnFirstIteration(statements, oracle, context, environment) {
    return certainlyExits(statements, oracle, context, environment);
}

function certainlyExits(statements, oracle, initialContext, environment) {
    let context = initialContext;

    for (const statement of statements ?? []) {
        if (context.unreachable) {
            return true;
        }

        if (!environment.isReachable(statement)) {
            continue;
        }

        switch (statement?.type) {
            case NodeTypes.RETURN_STATEMENT:
                return true;
            case NodeTypes.IF_STATEMENT:
                if (ifExits(statement, oracle, context, environment)) {
                    return true;
                }
                break;
            case NodeTypes.WHILE_STATEMENT:
                if (
                    oracle.evaluate(statement.condition, context) === true &&
                    certainlyExits(
                        statement.body?.statements,
                        oracle,
                        environment.afterGuard(context, statement.condition),
                        environment
                    )
                ) {
                    return true;
                }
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
                        environment.afterGuard(initialized, statement.condition),
                        environment
                    )
                ) {
                    return true;
                }
                break;
            }
            default:
                break;
        }

        context = environment.step(statement, context);
    }

    return context.unreachable;
}

/**
 * Un `si` sale con seguridad si toda rama que el oráculo no descarta sale. Un
 * `si` sin `sino` puede no tomar ninguna rama.
 */
function ifExits(statement, oracle, context, environment) {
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
                : environment.afterGuard(branchContext, condition);

            if (!certainlyExits(body, oracle, taken, environment)) {
                return false;
            }

            if (truth === true) {
                return true;
            }
        }

        branchContext = environment.afterGuard(branchContext, condition, false);
    }

    return true;
}
