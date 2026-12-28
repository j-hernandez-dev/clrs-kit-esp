import { CostExpressionKind } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";

/**
 * Cotas de ejecución por oráculo.
 *
 * Para cada oráculo (sin testigo o una entrada testigo concreta) y cada nodo
 * del árbol de costo se conservan:
 *
 * - `low`: cota inferior del costo de cualquier ejecución compatible con el
 *   oráculo. Las ramas indeterminadas toman la más barata, los ciclos su
 *   número mínimo de iteraciones y las llamadas a funciones del usuario
 *   cuentan sólo su costo constante;
 * - `high`: cota superior del mismo costo. Las ramas indeterminadas toman la
 *   más cara y los ciclos su número máximo de iteraciones;
 * - `exit`: si ejecutar el nodo sale de la función (`never`, `always` o
 *   `maybe`). Lo que sigue a una salida segura no se ejecuta, y lo que sigue
 *   a una salida posible no cuenta en la cota inferior.
 *
 * Con un testigo, `high` acota por arriba el mejor caso y `low` acota por
 * abajo el peor caso. Sin testigo, `low` es una cota inferior de toda
 * ejecución.
 */

export const ExecutionExit = Object.freeze({
    NEVER: "never",
    ALWAYS: "always",
    MAYBE: "maybe"
});

/** El oráculo cuando evalúa siempre con los mismos hechos. */
export function bindOracle(oracle, context) {
    return Object.freeze({
        id: oracle.id,
        label: oracle.label,
        lookup: oracle.lookup,
        hasSameContents: oracle.hasSameContents,
        evaluate: condition => oracle.evaluate(condition, context)
    });
}

/**
 * @param {ReadonlyArray<{ id: string }>} oracles
 * @param {(oracle: object) => { low: object, high: object, exit: string }} build
 */
export function createExecutionBounds(oracles, build) {
    return Object.freeze(
        Object.fromEntries(
            oracles.map(oracle => [
                oracle.id,
                Object.freeze(build(oracle))
            ])
        )
    );
}

export function leafExecutionBounds(
    oracles,
    { low, high, exit = ExecutionExit.NEVER }
) {
    return createExecutionBounds(oracles, () => ({
        low,
        high,
        exit
    }));
}

/**
 * Prefijo (un mismo camino para todos los oráculos) seguido de una secuencia
 * de nodos.
 */
export function sequenceExecutionBounds(
    oracles,
    prefix,
    items
) {
    return createExecutionBounds(oracles, oracle =>
        sequencePaths([
            ...(prefix == null ? [] : [prefix]),
            ...items.map(item => item[oracle.id])
        ])
    );
}

export function sequencePaths(paths) {
    const low = [];
    const high = [];
    let exit = ExecutionExit.NEVER;

    for (const path of paths) {
        if (path == null) {
            continue;
        }

        if (exit === ExecutionExit.ALWAYS) {
            break;
        }

        high.push(path.high);

        if (exit === ExecutionExit.NEVER) {
            low.push(path.low);
        }

        exit = sequenceExit(exit, path.exit);
    }

    return {
        low: sumOf(low),
        high: sumOf(high),
        exit
    };
}

/**
 * Cadena `si / sino si / sino`: `branches` en orden, cada uno con su
 * condición (o `null` para el `sino` o la ruta falsa implícita).
 */
export function alternativeExecutionBounds(
    oracles,
    branches
) {
    return createExecutionBounds(oracles, oracle => {
        const reachable = [];

        for (const branch of branches) {
            const truth = branch.condition == null
                ? true
                : oracle.evaluate(branch.condition);

            if (truth === false) {
                continue;
            }

            reachable.push(branch.bounds[oracle.id]);

            if (truth === true) {
                break;
            }
        }

        return alternativePaths(reachable);
    });
}

function alternativePaths(paths) {
    if (paths.length === 1) {
        return paths[0];
    }

    const exits = new Set(paths.map(path => path.exit));

    return {
        low: Cost.minimum(paths.map(path => path.low)),
        high: Cost.maximum(paths.map(path => path.high)),
        exit:
            exits.size === 1
                ? [...exits][0]
                : ExecutionExit.MAYBE
    };
}

/**
 * Ciclo con iteraciones acotadas por oráculo.
 *
 * @param {object} options
 * @param {(oracle: object) => { low: object, high: object, atLeastOne: boolean }} options.iterationsFor
 * @param {(iterations: object, body: object, side: "low" | "high", oracle: object) => object} options.costWith
 *   Costo total del ciclo para un número de iteraciones y un costo de cuerpo;
 *   `side` indica si se construye la cota inferior o la superior.
 * @param {object} options.body Cotas del cuerpo por oráculo.
 * @param {(oracle: object) => boolean} [options.firstIterationExits]
 *   Si la primera vuelta, cuando ocurre, sale de la función con seguridad.
 */
export function loopExecutionBounds(
    oracles,
    {
        iterationsFor,
        costWith,
        body,
        firstIterationExits = () => false
    }
) {
    return createExecutionBounds(oracles, oracle => {
        const iterations = iterationsFor(oracle);
        const bodyPath = body[oracle.id];
        const zero = Cost.constant(0);
        const one = Cost.constant(1);

        // Ninguna salida del cuerpo es posible si las relaciones de entrada
        // prueban cero vueltas. Sí se pagan la inicialización y la guarda.
        if (isZero(iterations.high)) {
            return {
                low: costWith(zero, zero, "low", oracle),
                high: costWith(zero, zero, "high", oracle),
                exit: ExecutionExit.NEVER
            };
        }

        if (bodyPath.exit === ExecutionExit.NEVER) {
            return {
                low: costWith(iterations.low, bodyPath.low, "low", oracle),
                high: costWith(iterations.high, bodyPath.high, "high", oracle),
                exit: ExecutionExit.NEVER
            };
        }

        const firstIteration =
            iterations.atLeastOne
                ? costWith(one, bodyPath.low, "low", oracle)
                : costWith(zero, zero, "low", oracle);

        if (
            bodyPath.exit === ExecutionExit.ALWAYS ||
            firstIterationExits(oracle)
        ) {
            return {
                low: firstIteration,
                high: costWith(
                    one,
                    bodyPath.high,
                    "high",
                    oracle
                ),
                exit:
                    iterations.atLeastOne
                        ? ExecutionExit.ALWAYS
                        : ExecutionExit.MAYBE
            };
        }

        return {
            low: firstIteration,
            high: costWith(iterations.high, bodyPath.high, "high", oracle),
            exit: ExecutionExit.MAYBE
        };
    });
}

function sequenceExit(previous, next) {
    if (
        previous === ExecutionExit.ALWAYS ||
        next === ExecutionExit.ALWAYS
    ) {
        return ExecutionExit.ALWAYS;
    }

    return previous === ExecutionExit.MAYBE ||
        next === ExecutionExit.MAYBE
        ? ExecutionExit.MAYBE
        : ExecutionExit.NEVER;
}

function sumOf(expressions) {
    if (expressions.length === 0) {
        return Cost.constant(0);
    }

    return expressions.length === 1
        ? expressions[0]
        : Cost.sum(expressions);
}

function isZero(expression) {
    const simplified = simplifyCostExpression(expression);

    return (
        simplified.kind === CostExpressionKind.CONSTANT &&
        simplified.value === 0
    );
}
