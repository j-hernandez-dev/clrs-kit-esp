import { analyzeFunctionInputs } from "./FunctionInputs.js";
import { symbolicFamilies } from "./SymbolicWitness.js";
import { createOracle } from "./WitnessEvaluation.js";

/**
 * Entradas testigo para el mejor y el peor caso.
 *
 * Una entrada testigo es una familia concreta y consistente de entradas de
 * cualquier tamaño. El costo de ejecutar la función con ella es, a la vez, una
 * cota superior del mejor caso y una cota inferior del peor caso. Para que el
 * resultado de cada comparación quede determinado sin ejecutar el programa,
 * los testigos son deliberadamente simples:
 *
 * - todos los elementos de los arreglos de entrada valen la misma constante P,
 *   mayor (o menor) que cualquier literal de la función;
 * - los escalares libres (parámetros que sólo se comparan con esos elementos)
 *   valen P, P + 1 o P - 1;
 * - las banderas libres (parámetros que sólo se usan como condición) valen
 *   VERDAD o FALSO.
 *
 * Los valores del «pool» son los elementos de esos arreglos y las variables o
 * arreglos locales que sólo reciben copias de ellos: la función los mueve,
 * pero no los transforma, así que todos conservan el valor P durante toda la
 * ejecución. Una comparación entre valores del pool, escalares libres y
 * literales tiene entonces el mismo resultado en cada evaluación.
 *
 * Los testigos ordenados (ascendente y descendente) asignan a los arreglos
 * de entrada valores distintos que dependen de la posición inicial (el
 * origen) de cada elemento: `H + k` o `H + M - k`, con `H` mayor que
 * cualquier literal y `M` mayor que toda longitud. Valen para los arreglos
 * que la función no pasa a otra función ni copia como un todo; puede
 * escribir sus elementos. Una comparación entre dos valores con origen
 * conocido se decide comparando sus orígenes con los hechos del contexto:
 * guardas, rangos de ciclos, definiciones como `n = Longitud(A)` y regiones de
 * orígenes que el contexto sigue a través de las escrituras
 * (`FactContext.js`).
 *
 * Las familias simbólicas resuelven fronteras afines para datos estables.
 * No combinan valores de distintos testigos: cada propuesta se evalúa de
 * nuevo en todas las guardas, con los hechos del punto de programa.
 *
 * Las comparaciones entre expresiones afines (medidas de entrada, variables
 * con hechos conocidos) se deciden con el contexto y a escala: para entradas
 * grandes `n > 0` es verdadera. Cualquier otra comparación queda
 * indeterminada.
 */

const NO_WITNESS_ID = "none";

const OFFSET = 10;

/**
 * @param {object} functionNode Declaración de función del AST.
 * @returns {ReadonlyArray<{ id: string, label: string, evaluate: (condition: object, context?: FactContext) => boolean | null }>}
 *   El primer oráculo (`none`) no fija valores de entrada: sólo decide con el
 *   contexto y a escala.
 */
export function createInputWitnessOracles(functionNode, facts = analyzeFunctionInputs(functionNode)) {
    const high = facts.maxLiteral + OFFSET;
    const low = facts.minLiteral - OFFSET;
    const relations = facts.freeScalars.size + facts.valueParameters.size > 0
        ? [["igual", 0], ["mayor", 1], ["menor", -1]]
        : [["igual", 0]];
    const flags = facts.freeFlags.size > 0
        ? [["verdaderas", true], ["falsas", false]]
        : [[null, null]];
    const oracles = [
        createOracle(NO_WITNESS_ID, "sin entrada testigo", facts, null)
    ];

    const pools = [["alto", high], ["bajo", low]];
    for (const value of facts.lookupLiterals ?? []) pools.push(["con valor " + value, value]);
    for (const [poolLabel, poolValue] of pools) {
        for (const [relationLabel, delta] of relations) {
            for (const [flagLabel, flagValue] of flags) {
                oracles.push(
                    createOracle(
                        [
                            `pool-${poolLabel}`,
                            `escalar-${relationLabel}`,
                            ...(flagLabel == null ? [] : [`banderas-${flagLabel}`])
                        ].join("-"),
                        `arreglos constantes ${poolLabel}s, escalares ${relationLabel}es` +
                            (flagLabel == null ? "" : ` y banderas ${flagLabel}`),
                        facts,
                        {
                            pool: poolValue,
                            scalar: poolValue + delta,
                            // Mayores que todo lo demás, o menores: con un
                            // valor aún más extremo se decide lo mismo.
                            extreme: poolValue === high && delta > 0 ||
                                poolValue === low && delta < 0,
                            flag: flagValue
                        }
                    )
                );
            }
        }
    }

    if (facts.orderedArrays.size > 0) {
        for (const [orderLabel, order] of [
            ["ascendente", 1],
            ["descendente", -1]
        ]) {
            for (const [flagLabel, flagValue] of flags) {
                oracles.push(
                    createOracle(
                        [
                            `orden-${orderLabel}`,
                            ...(flagLabel == null ? [] : [`banderas-${flagLabel}`])
                        ].join("-"),
                        `arreglos en orden ${orderLabel} con valores distintos` +
                            (flagLabel == null ? "" : ` y banderas ${flagLabel}`),
                        facts,
                        {
                            order,
                            pool: high,
                            flag: flagValue
                        }
                    )
                );
            }
        }
    }

    for (const [i, family] of symbolicFamilies(functionNode, facts).entries()) {
        oracles.push(createOracle("familia-" + (i + 1), family.label, facts, { family }));
    }

    return Object.freeze(oracles);
}

/**
 * El arreglo aparece como valor completo (no como `A[...]` ni `Longitud(A)`).
 */
