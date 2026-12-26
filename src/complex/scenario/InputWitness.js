import { logicalValue, skipsRight, walkEvaluated } from "../ir/ExpressionEvaluation.js";
import { symbolicFamilies } from "./SymbolicWitness.js";
import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { createFunctionIR } from "../ir/FunctionIR.js";
import { unwrapGroup, isIdentifier } from "../ir/SemanticExpression.js";
import { getStandardLibraryDefinition } from "../../standard-library/StandardLibraryCatalog.js";
import {
    FactContext,
    growingMeasures,
    isConstant,
    lengthSymbol,
    subtractAffine
} from "./FactContext.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { isEntryCopy } from "../ParameterEntryValues.js";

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

export const NO_WITNESS_ID = "none";

export const READ_ONLY_CALL_NAMES = Object.freeze([
    S.LENGTH, S.INDEX_OF, S.CONTAINS, S.SUM, S.COPY, S.MEAN, S.VARIANCE, S.MEDIAN, S.JOIN
]);

const READ_ONLY_CALLS = new Set(READ_ONLY_CALL_NAMES);

/** Ordenar o invertir cambia de sitio los elementos, no su valor. */
const MOVING_CALLS = new Set([S.SORT, S.REVERSE]);

function isCopyOfArray(node) {
    return node?.type === NodeTypes.FUNCTION_CALL && node.identifier.name === S.COPY &&
        node.arguments[0]?.type === NodeTypes.IDENTIFIER;
}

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

// Un argumento que sólo llega a parámetros de valor (p. ej. un selector)
// no se convierte en tamaño por cruzar una llamada. Las aristas recursivas
// o sin resumen conservan la clasificación prudente anterior.
export function functionInputs(functions, controlFlow, measuredBy = () => []) {
    const facts = new Map();
    const positions = new Map();
    const movers = new Map();
    const active = new Set();
    function visit(node, depth) {
        if (facts.has(node) || active.has(node) || depth > 24) return;
        active.add(node);
        const flow = controlFlow?.getFunction(node);
        for (const site of flow?.callSites ?? []) {
            const callee = functions.get(site.name);
            if (callee) visit(callee, depth + 1);
        }
        active.delete(node);
        const inputs = analyzeFunctionInputs(node, flow?.ir, positions, movers, measuredBy(node.identifier.name));
        facts.set(node, inputs);
        movers.set(node.identifier.name, new Set(node.parameters.flatMap((parameter, index) =>
            inputs.poolArrays.has(parameter.identifier.name) ? [index] : []
        )));
        const values = new Set();
        node.parameters.forEach((parameter, index) => {
            const name = parameter.identifier.name;
            if (inputs.freeScalars.has(name) || inputs.freeFlags.has(name) ||
                inputs.valueParameters.has(name)) values.add(index);
        });
        positions.set(node.identifier.name, values);
    }
    for (const node of functions.values()) visit(node, 0);
    return facts;
}

/**
 * Hechos de la función que determinan qué valores controla un testigo.
 *
 * `elementMovers`: de cada función ya analizada, en qué posiciones recibe
 * arreglos cuyos elementos sólo cambia de sitio. Un arreglo constante lo sigue
 * siendo después de esa llamada. `measured`: parámetros que forman la medida de
 * su recursión.
 */
export function analyzeFunctionInputs(
    functionNode,
    ir = createFunctionIR(functionNode),
    valueArguments = null,
    elementMovers = null,
    measured = []
) {
    const parameters = functionNode?.parameters ?? [];
    const arrayParameters = new Set();
    const scalarParameters = new Set();

    for (const parameter of parameters) {
        const name = parameter.identifier?.name;

        if (name == null) {
            continue;
        }

        if ((parameter.dimensions?.length ?? 0) > 0) {
            arrayParameters.add(name);
        } else {
            scalarParameters.add(name);
        }
    }

    const statements = functionNode?.body?.statements ?? [];
    const assignments = [];
    const loopVariables = new Set(ir.loops
        .filter(loop => loop.counting != null)
        .map(loop => loop.counting.variable));
    const calledArrays = new Set();
    // Arreglos que pueden recibir valores nuevos en otra función.
    const refilledArrays = new Set();
    const readTargets = new Set();
    const literals = [0];
    const lookupLiterals = new Set();
    const escaped = new Set();
    const rememberUses = node => walkEvaluated(node, item => {
        if (item.type === NodeTypes.IDENTIFIER) escaped.add(item.name);
    });

    walkEvaluated(statements, node => {
        if (node.type === NodeTypes.FUNCTION_CALL && [S.CONTAINS, S.INDEX_OF].includes(node.identifier.name)) {
            const needle = node.arguments[1];
            if (needle?.type === NodeTypes.NUMBER_LITERAL && lookupLiterals.size < 4) {
                lookupLiterals.add(Number(needle.value));
            }
        }
        if (node.type === NodeTypes.ASSIGNMENT) {
            assignments.push(node);
            if (node.right?.type !== NodeTypes.FUNCTION_CALL ||
                !READ_ONLY_CALLS.has(node.right.identifier.name)) rememberUses(node.right);
        }

        if (node.type === NodeTypes.READ_STATEMENT) {
            for (const target of node.identifiers ?? node.targets ?? []) {
                const name = targetName(target);

                if (name != null) {
                    readTargets.add(name);
                }
            }
        }

        // Un arreglo pasado a otra función podría recibir valores calculados.
        // Longitud sólo lee su longitud. Pasarlo a la propia función en la misma
        // posición conserva el testigo: es la misma entrada.
        if (
            node.type === NodeTypes.FUNCTION_CALL &&
            !READ_ONLY_CALLS.has(node.identifier?.name)
        ) {
            rememberUses(node.arguments);
            (node.arguments ?? []).forEach((argument, index) => {
                if (
                    argument?.type === NodeTypes.IDENTIFIER &&
                    !isPassThrough(functionNode, node, index)
                ) {
                    calledArrays.add(argument.name);

                    if (
                        !MOVING_CALLS.has(node.identifier.name) &&
                        !elementMovers?.get(node.identifier.name)?.has(index)
                    ) {
                        refilledArrays.add(argument.name);
                    }
                }
            });
        }

        if (
            node.type === NodeTypes.NUMBER_LITERAL &&
            Number.isFinite(Number(node.value))
        ) {
            literals.push(Number(node.value));
        }
    });

    const poolArrays = new Set(
        [...arrayParameters].filter(name => !refilledArrays.has(name))
    );
    // Arreglos cuyos elementos conservan su identidad de origen: no se pasan
    // a otra función, no se leen completos, no se reasignan ni se copian
    // como un todo (un alias permitiría escribirlos sin que se note).
    // Una copia local sólo devuelta no admite ninguna escritura intermedia.
    const orderedArrays = new Set(
        [...arrayParameters].filter(name =>
            !calledArrays.has(name) &&
            !readTargets.has(name) &&
            assignments.every(assignment =>
                !(
                    assignment.left?.type === NodeTypes.IDENTIFIER &&
                    assignment.left.name === name
                ) &&
                (ir.isReturnCopy(assignment) || !containsIdentifier(assignment.right, name))
            )
        )
    );
    const poolVariables = new Set();

    for (const assignment of assignments) {
        const target = assignment.left;

        if (target?.type === NodeTypes.ACCESS) {
            const name = target.identifier?.name;

            if (name != null && !refilledArrays.has(name)) {
                poolArrays.add(name);
            }
        } else if (target?.type === NodeTypes.IDENTIFIER) {
            if (assignment.right?.type === NodeTypes.ARRAY_EXPRESSION) {
                if (!refilledArrays.has(target.name)) {
                    poolArrays.add(target.name);
                }
            } else if (isCopyOfArray(assignment.right)) {
                if (!refilledArrays.has(target.name)) {
                    poolArrays.add(target.name);
                }
            } else if (!loopVariables.has(target.name)) {
                poolVariables.add(target.name);
            }
        }
    }

    for (const name of [...loopVariables, ...readTargets]) {
        poolVariables.delete(name);
        poolArrays.delete(name);
    }

    // Un parámetro que la función reasigna sólo con valores del pool puede
    // empezar valiendo también P: su valor de entrada es libre.
    const entryCopies = assignments.filter(isEntryCopy);

    for (const { right } of entryCopies) {
        poolVariables.add(right.name);
    }

    // Punto fijo: se descarta todo destino que reciba algo que no sea una
    // copia de un valor del pool.
    let changed = true;

    while (changed) {
        changed = false;

        for (const { left, right } of entryCopies) {
            if (poolVariables.has(right.name) && !(
                poolVariables.has(left.name) &&
                usedOnlyAgainstPool(right.name, statements, poolArrays, poolVariables)
            )) {
                poolVariables.delete(right.name);
                changed = true;
            }
        }

        for (const assignment of assignments) {
            const target = assignment.left;
            const name = targetName(target);

            if (name == null) {
                continue;
            }

            const copied = isCopyOfArray(assignment.right) ? assignment.right.arguments[0].name : null;
            const isArrayTarget =
                target.type === NodeTypes.ACCESS ||
                copied != null ||
                assignment.right?.type === NodeTypes.ARRAY_EXPRESSION;
            const set = isArrayTarget ? poolArrays : poolVariables;

            if (!set.has(name)) {
                continue;
            }

            const valid = copied != null && target.type !== NodeTypes.ACCESS
                ? poolArrays.has(copied)
                : isArrayTarget && target.type !== NodeTypes.ACCESS
                ? (assignment.right.elements ?? []).every(element =>
                    isPoolValue(element, poolArrays, poolVariables)
                )
                : isPoolValue(assignment.right, poolArrays, poolVariables);

            if (!valid) {
                set.delete(name);
                changed = true;
            }
        }
    }

    const assignedNames = new Set(
        assignments.map(assignment => targetName(assignment.left))
    );
    const unassigned = [...scalarParameters].filter(name =>
        !assignedNames.has(name) &&
        !readTargets.has(name) &&
        !poolVariables.has(name)
    );
    // Un valor de entrada que se copia a una variable llega a donde llegue ella.
    const copied = new Set(entryCopies.map(({ right }) => right.name));
    const freeScalars = new Set(
        unassigned.filter(name =>
            !copied.has(name) &&
            usedOnlyAgainstPool(
                name,
                statements,
                poolArrays,
                poolVariables,
                functionNode
            )
        )
    );
    const freeFlags = new Set(
        unassigned.filter(name =>
            !freeScalars.has(name) &&
            usedOnlyAsCondition(name, statements)
        )
    );
    // Un parámetro escalar es una medida si actúa como tamaño: aparece en
    // la guarda o los límites de un ciclo, en los argumentos de una llamada
    // (en la recursiva, si forma la medida o interviene en otro parámetro:
    // `F(n - 1, x + 1)` sólo pasa `x` al nivel siguiente) o en una variable
    // que llega a ellos. Los demás son valores
    // (`si x > 0`): no crecen con la entrada, así que sus comparaciones no se
    // deciden a escala y los testigos prueban valores a ambos lados.
    const sizeRelevant = sizeRelevantNames(
        statements, assignments, valueArguments, functionNode, measured
    );
    const sizeParameters = new Set(
        unassigned.filter(name =>
            !freeScalars.has(name) &&
            !freeFlags.has(name) &&
            sizeRelevant.has(name)
        )
    );
    const valueParameters = new Set(
        unassigned.filter(name =>
            !freeScalars.has(name) &&
            !freeFlags.has(name) &&
            !sizeRelevant.has(name)
        )
    );

    const stableRows = new Map();
    for (const statement of statements) {
        if (statement.type !== NodeTypes.ASSIGNMENT || statement.left?.type !== NodeTypes.IDENTIFIER ||
            statement.right?.type !== NodeTypes.ARRAY_EXPRESSION) continue;
        const name = statement.left.name;
        if (!escaped.has(name) && !readTargets.has(name) && !arrayParameters.has(name) &&
            !scalarParameters.has(name) && assignments.every(item => item === statement || targetName(item.left) !== name)) {
            stableRows.set(name, statement.right);
        }
    }
    return Object.freeze({
        measures: growingMeasures(name => isInputMeasure(name, { sizeParameters, arrayParameters })),
        arrayParameters,
        stableRows,
        lookupLiterals,
        lookupArrays: new Set([...poolArrays].filter(name => arrayParameters.has(name) &&
            !readTargets.has(name) && !escaped.has(name) && !assignedNames.has(name))),
        orderedArrays,
        poolArrays,
        poolVariables,
        freeScalars,
        freeFlags,
        sizeParameters,
        valueParameters,
        maxLiteral: Math.max(...literals),
        minLiteral: Math.min(...literals)
    });
}

function createOracle(id, label, facts, values) {
    return Object.freeze({
        id,
        label,
        // Valor de los elementos de un arreglo constante.
        pool: values?.pool ?? null,
        extreme: values?.extreme === true,
        // En un arreglo de entrada uniforme sin escrituras se conoce tanto
        // el acierto en la primera posición como la ausencia del elemento.
        lookup: call => {
            const [array, needle] = call.arguments;
            if (values == null || values.order || values.family || !facts.lookupArrays.has(array?.name)) return null;
            if (needle?.type === NodeTypes.NUMBER_LITERAL) return values.pool === Number(needle.value);
            if (needle?.type === NodeTypes.IDENTIFIER &&
                (facts.valueParameters.has(needle.name) || facts.freeScalars.has(needle.name))) {
                return values.pool === values.scalar;
            }
            return null;
        },
        evaluate: (condition, context = FactContext.empty()) =>
            evaluateCondition(condition, facts, values, context)
    });
}

function evaluateCondition(node, facts, values, context) {
    switch (node?.type) {
        case NodeTypes.GROUP_EXPRESSION:
            return evaluateCondition(node.expression, facts, values, context);
        case NodeTypes.LOGICAL_NOT: {
            const operand = evaluateCondition(node.operand, facts, values, context);

            return operand == null ? null : !operand;
        }
        case NodeTypes.LOGICAL_EXPRESSION: {
            return logicalValue(node.operator,
                evaluateCondition(node.left, facts, values, context),
                () => evaluateCondition(node.right, facts, values, context));
        }
        case NodeTypes.BOOLEAN_LITERAL:
            return node.value === "TRUE" || node.value === true;
        case NodeTypes.IDENTIFIER:
            if (values?.family) return values.family.flag(node.name);
            return facts.freeFlags.has(node.name) && values != null
                ? values.flag
                : null;
        case NodeTypes.BINARY_EXPRESSION:
            return COMPARISONS.has(node.operator)
                ? compareTerms(
                    node.operator,
                    termValue(node.left, facts, values, context),
                    termValue(node.right, facts, values, context),
                    facts,
                    values,
                    context
                )
                : null;
        default:
            return null;
    }
}

const COMPARISONS = new Set(["<", "<=", ">", ">=", "==", "!="]);

/**
 * Valor de un operando:
 *
 * - `finite`: un número fijo (valor del pool o escalar libre de un testigo
 *   constante, o una constante);
 * - `origin`: bajo un testigo ordenado, un valor copiado de la entrada con
 *   cotas afines de su origen;
 * - `affine`: una expresión afín en variables y medidas.
 */
function termValue(node, facts, values, context) {
    if (values?.family) {
        const affine = values.family.term(node, context);
        if (affine == null) return null;
        return isConstant(affine) ? finite(affine.constant) : { kind: "affine", affine };
    }
    const ordered = values?.order != null;

    if (ordered) {
        const origin = context.originOf(node);

        if (origin != null) {
            return { kind: "origin", ...origin };
        }
    }

    if (isPoolValue(node, facts.poolArrays, facts.poolVariables)) {
        return values == null || ordered ? null : finite(values.pool);
    }

    if (
        node?.type === NodeTypes.IDENTIFIER &&
        (facts.freeScalars.has(node.name) || facts.valueParameters.has(node.name))
    ) {
        return values == null || ordered ? null : finite(values.scalar);
    }

    if (
        node?.type === NodeTypes.IDENTIFIER &&
        facts.freeFlags.has(node.name)
    ) {
        return null;
    }

    const affine = context.affineOf(node);

    if (affine == null) {
        return null;
    }

    return isConstant(affine)
        ? finite(affine.constant)
        : { kind: "affine", affine };
}

function finite(value) {
    return { kind: "finite", value };
}

function compareTerms(operator, left, right, facts, values, context) {
    if (left == null || right == null) {
        return null;
    }

    if (left.kind === "finite" && right.kind === "finite") {
        return compareNumbers(operator, left.value, right.value);
    }

    const { measures } = facts;

    if (left.kind === "origin" || right.kind === "origin") {
        if (left.kind === "origin" && right.kind === "origin") {
            // En el testigo ascendente el valor crece con el origen; en el
            // descendente, decrece.
            return compareOrigins(
                values.order > 0 ? operator : FLIPPED[operator],
                left,
                right,
                context,
                measures
            );
        }

        // Todo valor ordenado vale al menos H, mayor que las constantes
        // menores que H.
        const other = left.kind === "origin" ? right : left;

        if (other.kind !== "finite" || other.value >= values.pool) {
            return null;
        }

        return compareNumbers(
            operator,
            left.kind === "origin" ? 1 : -1,
            0
        );
    }

    return context.decide(
        operator,
        subtractAffine(asAffine(left), asAffine(right)),
        measures
    );
}

const FLIPPED = Object.freeze({
    "<": ">",
    "<=": ">=",
    ">": "<",
    ">=": "<=",
    "==": "==",
    "!=": "!="
});

/**
 * Decide `origen(izquierdo) ⋈ origen(derecho)` con las cotas de ambos. Dos
 * valores con el mismo origen son iguales y con orígenes distintos, distintos.
 */
function compareOrigins(operator, left, right, context, isMeasure) {
    const holds = (bounds, others, relation) =>
        bounds.some(bound =>
            others.some(other =>
                context.decide(
                    relation,
                    subtractAffine(bound, other),
                    isMeasure
                ) === true
            )
        );
    const greater = holds(left.lows, right.highs, ">");
    const greaterOrEqual = holds(left.lows, right.highs, ">=");
    const less = holds(left.highs, right.lows, "<");
    const lessOrEqual = holds(left.highs, right.lows, "<=");

    switch (operator) {
        case ">":
            return greater ? true : lessOrEqual ? false : null;
        case ">=":
            return greaterOrEqual ? true : less ? false : null;
        case "<":
            return less ? true : greaterOrEqual ? false : null;
        case "<=":
            return lessOrEqual ? true : greater ? false : null;
        case "==":
            return greater || less
                ? false
                : greaterOrEqual && lessOrEqual
                    ? true
                    : null;
        case "!=":
            return greater || less
                ? true
                : greaterOrEqual && lessOrEqual
                    ? false
                    : null;
        default:
            return null;
    }
}

function compareNumbers(operator, left, right) {
    switch (operator) {
        case "<":
            return left < right;
        case "<=":
            return left <= right;
        case ">":
            return left > right;
        case ">=":
            return left >= right;
        case "==":
            return left === right;
        case "!=":
            return left !== right;
        default:
            return null;
    }
}

function asAffine(term) {
    return term.kind === "affine"
        ? term.affine
        : { coefficients: {}, constant: term.value };
}

/**
 * Medidas de entrada: parámetros usados como tamaños y longitudes de los
 * arreglos de entrada. Crecen sin límite con la entrada.
 */
function isInputMeasure(name, { sizeParameters, arrayParameters }) {
    return sizeParameters.has(name) ||
        [...arrayParameters].some(array => lengthSymbol(array) === name);
}

function isPoolValue(node, poolArrays, poolVariables) {
    let current = node;

    while (current?.type === NodeTypes.GROUP_EXPRESSION) {
        current = current.expression;
    }

    if (current?.type === NodeTypes.ACCESS) {
        return poolArrays.has(current.identifier?.name);
    }

    return (
        current?.type === NodeTypes.IDENTIFIER &&
        poolVariables.has(current.name)
    );
}

/**
 * Un escalar es libre si cada aparición es un operando directo de una
 * comparación cuyo otro operando es un valor del pool, o un argumento de
 * `escribir`. Cualquier otro uso (límites, índices, aritmética, llamadas) lo
 * convierte en una medida o en un valor calculado.
 */
function usedOnlyAgainstPool(
    name,
    statements,
    poolArrays,
    poolVariables,
    functionNode = null
) {
    let valid = true;

    const visit = (node, allowed) => {
        if (!valid || node == null || typeof node !== "object") {
            return;
        }

        if (Array.isArray(node)) {
            node.forEach(item => visit(item, allowed));
            return;
        }

        if (isEntryCopy(node)) {
            return;
        }

        // Pasarlo a la propia función en su misma posición no lo transforma.
        if (node.type === NodeTypes.FUNCTION_CALL) {
            (node.arguments ?? []).forEach((argument, index) =>
                visit(
                    argument,
                    isIdentifier(argument, name) &&
                        isPassThrough(functionNode, node, index)
                )
            );
            return;
        }

        if (node.type === NodeTypes.IDENTIFIER && node.name === name) {
            if (!allowed) {
                valid = false;
            }

            return;
        }

        if (
            node.type === NodeTypes.BINARY_EXPRESSION &&
            COMPARISONS.has(node.operator)
        ) {
            const leftIsName = isIdentifier(node.left, name);
            const rightIsName = isIdentifier(node.right, name);

            visit(
                node.left,
                leftIsName &&
                    isPoolValue(node.right, poolArrays, poolVariables)
            );
            visit(
                node.right,
                rightIsName &&
                    isPoolValue(node.left, poolArrays, poolVariables)
            );
            return;
        }

        if (node.type === NodeTypes.WRITE_STATEMENT) {
            for (const expression of node.expressions ?? []) {
                visit(
                    expression,
                    isIdentifier(expression, name)
                );
            }

            return;
        }

        for (const [key, value] of Object.entries(node)) {
            if (key !== "location") {
                visit(value, false);
            }
        }
    };

    visit(statements, false);

    return valid;
}

/**
 * Una bandera es libre si sólo aparece como condición completa (o dentro de
 * `no`, `y`, `o`) de un `si` o un `mientras`.
 */
function usedOnlyAsCondition(name, statements) {
    let valid = true;
    let used = false;

    const visitCondition = node => {
        if (node == null) {
            return;
        }

        if (isIdentifier(node, name)) {
            used = true;
            return;
        }

        if (node.type === NodeTypes.GROUP_EXPRESSION) {
            visitCondition(node.expression);
        } else if (node.type === NodeTypes.LOGICAL_NOT) {
            visitCondition(node.operand);
        } else if (node.type === NodeTypes.LOGICAL_EXPRESSION) {
            visitCondition(node.left);
            if (!skipsRight(node)) visitCondition(node.right);
        } else {
            visit(node);
        }
    };
    const visit = node => {
        if (!valid || node == null || typeof node !== "object") {
            return;
        }

        if (Array.isArray(node)) {
            node.forEach(visit);
            return;
        }

        if (node.type === NodeTypes.IDENTIFIER && node.name === name) {
            valid = false;
            return;
        }

        if (
            node.type === NodeTypes.LOGICAL_EXPRESSION ||
            node.type === NodeTypes.LOGICAL_NOT
        ) {
            visitCondition(node);
            return;
        }

        if (
            node.type === NodeTypes.IF_STATEMENT ||
            node.type === NodeTypes.WHILE_STATEMENT
        ) {
            visitCondition(node.condition);

            for (const branch of node.elseIfBranches ?? []) {
                visitCondition(branch.condition);
                visit(branch.block);
            }

            visit(node.thenBlock);
            visit(node.elseBlock);
            visit(node.body);
            return;
        }

        for (const [key, value] of Object.entries(node)) {
            if (key !== "location") {
                visit(value);
            }
        }
    };

    visit(statements);

    return valid && used;
}

/**
 * El arreglo aparece como valor completo (no como `A[...]` ni `Longitud(A)`).
 */
/**
 * Nombres que determinan cuántas veces se repite algo: los de las guardas y
 * límites de los ciclos y los argumentos de llamadas a funciones del
 * usuario, cerrados por las asignaciones a esas variables.
 */
function sizeRelevantNames(statements, assignments, valueArguments, functionNode, measured) {
    const relevant = new Set(measured);
    const add = (node, except = null) => walkEvaluated(node, current => {
        if (current.type === NodeTypes.IDENTIFIER && current.name !== except) {
            relevant.add(current.name);
        }
    });
    // `A[i] != x` compara `x` con un elemento: es un dato, no una medida.
    const addCondition = node => {
        switch (node?.type) {
            case NodeTypes.GROUP_EXPRESSION:
                return addCondition(node.expression);
            case NodeTypes.LOGICAL_NOT:
                return addCondition(node.operand);
            case NodeTypes.LOGICAL_EXPRESSION:
                addCondition(node.left);
                return addCondition(node.right);
            case NodeTypes.BINARY_EXPRESSION: {
                const sides = [node.left, node.right].map(unwrapGroup);
                const element = sides.find(side => side.type === NodeTypes.ACCESS);
                const other = sides.find(side => side !== element);

                return add(element != null && other?.type === NodeTypes.IDENTIFIER ? element : node);
            }
            default:
                return add(node);
        }
    };

    walkEvaluated(statements, node => {
        if (node.type === NodeTypes.WHILE_STATEMENT) {
            addCondition(node.condition);
        }

        if (node.type === NodeTypes.FOR_STATEMENT) {
            addCondition(node.condition);
            add(node.initializer?.right);
            add(node.increment?.right);
        }

        if (
            node.type === NodeTypes.FUNCTION_CALL &&
            getStandardLibraryDefinition(node.identifier?.name) == null
        ) {
            const positions = valueArguments?.get(node.identifier.name);
            node.arguments.forEach((arg, index) => {
                if (!positions?.has(index)) add(arg, ownParameter(functionNode, node, index));
            });
        }
    });

    let changed = true;

    while (changed) {
        const before = relevant.size;

        for (const assignment of assignments) {
            const target = assignment.left;

            if (
                target?.type === NodeTypes.IDENTIFIER &&
                relevant.has(target.name)
            ) {
                add(assignment.right);
            }
        }

        changed = relevant.size !== before;
    }

    return relevant;
}

function containsIdentifier(node, name) {
    if (node == null || typeof node !== "object") {
        return false;
    }

    if (Array.isArray(node)) {
        return node.some(item => containsIdentifier(item, name));
    }

    if (node.type === NodeTypes.IDENTIFIER) {
        return node.name === name;
    }

    if (node.type === NodeTypes.ACCESS) {
        return containsIdentifier(node.indexes, name);
    }

    if (
        node.type === NodeTypes.FUNCTION_CALL &&
        READ_ONLY_CALLS.has(node.identifier?.name)
    ) {
        return false;
    }

    return Object.entries(node).some(([key, value]) =>
        key !== "location" && containsIdentifier(value, name)
    );
}

/**
 * El argumento `index` de la llamada es el mismo parámetro de la función que
 * se llama a sí misma.
 */
function isPassThrough(functionNode, call, index) {
    const parameter = ownParameter(functionNode, call, index);

    return parameter != null && isIdentifier(call.arguments?.[index], parameter);
}

/** Parámetro al que llega ese argumento si la función se llama a sí misma. */
function ownParameter(functionNode, call, index) {
    return functionNode != null && call.identifier?.name === functionNode.identifier?.name
        ? functionNode.parameters?.[index]?.identifier?.name ?? null
        : null;
}

function targetName(target) {
    if (target?.type === NodeTypes.ACCESS) {
        return target.identifier?.name ?? null;
    }

    return target?.type === NodeTypes.IDENTIFIER
        ? target.name
        : null;
}

