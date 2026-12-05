import { NodeTypes } from "../../ast/core/NodeTypes.js";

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
 * Las comparaciones entre medidas de entrada (parámetros usados como tamaños,
 * longitudes de arreglos) se deciden a escala: para entradas grandes `n > 0`
 * es verdadera. Cualquier otra comparación queda indeterminada.
 */

export const NO_WITNESS_ID = "none";

const READ_ONLY_CALLS = new Set(["LONG"]);

const OFFSET = 10;

/**
 * @param {object} functionNode Declaración de función del AST.
 * @returns {ReadonlyArray<{ id: string, label: string, evaluate: (condition: object) => boolean | null }>}
 *   El primer oráculo (`none`) no fija valores de entrada: sólo decide a escala.
 */
export function createInputWitnessOracles(functionNode) {
    const facts = analyzeFunctionInputs(functionNode);
    const high = facts.maxLiteral + OFFSET;
    const low = facts.minLiteral - OFFSET;
    const relations = facts.freeScalars.size > 0
        ? [["igual", 0], ["mayor", 1], ["menor", -1]]
        : [["igual", 0]];
    const flags = facts.freeFlags.size > 0
        ? [["verdaderas", true], ["falsas", false]]
        : [[null, null]];
    const oracles = [
        createOracle(NO_WITNESS_ID, "sin entrada testigo", facts, null)
    ];

    for (const [poolLabel, poolValue] of [["alto", high], ["bajo", low]]) {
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
                            flag: flagValue
                        }
                    )
                );
            }
        }
    }

    return Object.freeze(oracles);
}

/**
 * Hechos de la función que determinan qué valores controla un testigo.
 */
export function analyzeFunctionInputs(functionNode) {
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
    const loopVariables = new Set();
    const calledArrays = new Set();
    const readTargets = new Set();
    const literals = [0];

    walk(statements, node => {
        if (node.type === NodeTypes.ASSIGNMENT) {
            assignments.push(node);
        }

        if (node.type === NodeTypes.FOR_STATEMENT) {
            const variable = node.initializer?.left?.name;

            if (variable != null) {
                loopVariables.add(variable);
            }
        }

        if (node.type === NodeTypes.READ_STATEMENT) {
            for (const target of node.targets ?? node.variables ?? []) {
                const name = targetName(target);

                if (name != null) {
                    readTargets.add(name);
                }
            }
        }

        // Un arreglo pasado a otra función podría recibir valores calculados.
        // LONG sólo lee su longitud.
        if (
            node.type === NodeTypes.FUNCTION_CALL &&
            !READ_ONLY_CALLS.has(node.identifier?.name)
        ) {
            for (const argument of node.arguments ?? []) {
                if (argument?.type === NodeTypes.IDENTIFIER) {
                    calledArrays.add(argument.name);
                }
            }
        }

        if (
            node.type === NodeTypes.NUMBER_LITERAL &&
            Number.isFinite(Number(node.value))
        ) {
            literals.push(Number(node.value));
        }
    });

    const poolArrays = new Set(
        [...arrayParameters].filter(name => !calledArrays.has(name))
    );
    const poolVariables = new Set();

    for (const assignment of assignments) {
        const target = assignment.left;

        if (target?.type === NodeTypes.ACCESS) {
            const name = target.identifier?.name;

            if (name != null && !calledArrays.has(name)) {
                poolArrays.add(name);
            }
        } else if (target?.type === NodeTypes.IDENTIFIER) {
            if (assignment.right?.type === NodeTypes.ARRAY_EXPRESSION) {
                if (!calledArrays.has(target.name)) {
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

    // Punto fijo: se descarta todo destino que reciba algo que no sea una
    // copia de un valor del pool.
    let changed = true;

    while (changed) {
        changed = false;

        for (const assignment of assignments) {
            const target = assignment.left;
            const name = targetName(target);

            if (name == null) {
                continue;
            }

            const isArrayTarget =
                target.type === NodeTypes.ACCESS ||
                assignment.right?.type === NodeTypes.ARRAY_EXPRESSION;
            const set = isArrayTarget ? poolArrays : poolVariables;

            if (!set.has(name)) {
                continue;
            }

            const valid = isArrayTarget && target.type !== NodeTypes.ACCESS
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
        !readTargets.has(name)
    );
    const freeScalars = new Set(
        unassigned.filter(name =>
            usedOnlyAgainstPool(
                name,
                statements,
                poolArrays,
                poolVariables
            )
        )
    );
    const freeFlags = new Set(
        unassigned.filter(name =>
            !freeScalars.has(name) &&
            usedOnlyAsCondition(name, statements)
        )
    );
    const sizeParameters = new Set(
        unassigned.filter(name =>
            !freeScalars.has(name) &&
            !freeFlags.has(name)
        )
    );

    return Object.freeze({
        arrayParameters,
        poolArrays,
        poolVariables,
        freeScalars,
        freeFlags,
        sizeParameters,
        maxLiteral: Math.max(...literals),
        minLiteral: Math.min(...literals)
    });
}

function createOracle(id, label, facts, values) {
    return Object.freeze({
        id,
        label,
        evaluate: condition => evaluateCondition(condition, facts, values)
    });
}

function evaluateCondition(node, facts, values) {
    switch (node?.type) {
        case NodeTypes.GROUP_EXPRESSION:
            return evaluateCondition(node.expression, facts, values);
        case NodeTypes.LOGICAL_NOT: {
            const operand = evaluateCondition(node.operand, facts, values);

            return operand == null ? null : !operand;
        }
        case NodeTypes.LOGICAL_EXPRESSION: {
            const left = evaluateCondition(node.left, facts, values);
            const right = evaluateCondition(node.right, facts, values);

            if (node.operator === "&&") {
                return left === false || right === false
                    ? false
                    : left === true && right === true
                        ? true
                        : null;
            }

            if (node.operator === "||") {
                return left === true || right === true
                    ? true
                    : left === false && right === false
                        ? false
                        : null;
            }

            return null;
        }
        case NodeTypes.BOOLEAN_LITERAL:
            return node.value === "TRUE" || node.value === true;
        case NodeTypes.IDENTIFIER:
            return facts.freeFlags.has(node.name) && values != null
                ? values.flag
                : null;
        case NodeTypes.BINARY_EXPRESSION:
            return COMPARISONS.has(node.operator)
                ? compareTerms(
                    node.operator,
                    termValue(node.left, facts, values),
                    termValue(node.right, facts, values)
                )
                : null;
        default:
            return null;
    }
}

const COMPARISONS = new Set(["<", "<=", ">", ">=", "==", "!="]);

/**
 * Valor de un operando: finito (pool, escalar libre o literal) o una medida
 * afín de las entradas que crece sin límite.
 */
function termValue(node, facts, values) {
    if (
        isPoolValue(node, facts.poolArrays, facts.poolVariables)
    ) {
        return values == null ? null : finite(values.pool);
    }

    if (
        node?.type === NodeTypes.IDENTIFIER &&
        facts.freeScalars.has(node.name)
    ) {
        return values == null ? null : finite(values.scalar);
    }

    const affine = sizeAffine(node, facts);

    if (affine == null) {
        return null;
    }

    return Object.keys(affine.coefficients).length === 0
        ? finite(affine.constant)
        : { kind: "measure", affine };
}

function finite(value) {
    return { kind: "finite", value };
}

function compareTerms(operator, left, right) {
    if (left == null || right == null) {
        return null;
    }

    if (left.kind === "finite" && right.kind === "finite") {
        return compareNumbers(operator, left.value, right.value);
    }

    const difference = subtractAffine(
        asAffine(left),
        asAffine(right)
    );
    const signs = new Set(
        Object.values(difference.coefficients)
            .filter(value => value !== 0)
            .map(Math.sign)
    );

    if (signs.size === 0) {
        return compareNumbers(operator, difference.constant, 0);
    }

    if (signs.size > 1) {
        return null;
    }

    // Para entradas grandes la diferencia tiende a ±∞.
    return compareNumbers(
        operator,
        [...signs][0] > 0 ? Infinity : -Infinity,
        0
    );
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
    return term.kind === "measure"
        ? term.affine
        : { coefficients: {}, constant: term.value };
}

function subtractAffine(left, right) {
    const coefficients = { ...left.coefficients };

    for (const [name, value] of Object.entries(right.coefficients)) {
        coefficients[name] = (coefficients[name] ?? 0) - value;
    }

    return {
        coefficients,
        constant: left.constant - right.constant
    };
}

/**
 * Forma afín de una expresión sobre medidas de entrada (parámetros usados como
 * tamaños y LONG de arreglos de entrada) y literales.
 */
function sizeAffine(node, facts) {
    switch (node?.type) {
        case NodeTypes.NUMBER_LITERAL: {
            const value = Number(node.value);

            return Number.isFinite(value)
                ? { coefficients: {}, constant: value }
                : null;
        }
        case NodeTypes.IDENTIFIER:
            return facts.sizeParameters.has(node.name)
                ? { coefficients: { [node.name]: 1 }, constant: 0 }
                : null;
        case NodeTypes.GROUP_EXPRESSION:
            return sizeAffine(node.expression, facts);
        case NodeTypes.UNARY: {
            const operand = sizeAffine(node.operand ?? node.argument, facts);

            return operand == null || node.operator !== "-"
                ? null
                : scaleAffine(operand, -1);
        }
        case NodeTypes.FUNCTION_CALL: {
            const argument = node.arguments?.[0];

            return node.identifier?.name === "LONG" &&
                node.arguments?.length === 1 &&
                argument?.type === NodeTypes.IDENTIFIER &&
                facts.arrayParameters.has(argument.name)
                ? {
                    coefficients: { [`LONG(${argument.name})`]: 1 },
                    constant: 0
                }
                : null;
        }
        case NodeTypes.BINARY_EXPRESSION: {
            const left = sizeAffine(node.left, facts);
            const right = sizeAffine(node.right, facts);

            if (left == null || right == null) {
                return null;
            }

            if (node.operator === "+") {
                return subtractAffine(left, scaleAffine(right, -1));
            }

            if (node.operator === "-") {
                return subtractAffine(left, right);
            }

            if (node.operator === "*") {
                if (Object.keys(left.coefficients).length === 0) {
                    return scaleAffine(right, left.constant);
                }

                if (Object.keys(right.coefficients).length === 0) {
                    return scaleAffine(left, right.constant);
                }
            }

            return null;
        }
        default:
            return null;
    }
}

function scaleAffine(affine, factor) {
    return {
        coefficients: Object.fromEntries(
            Object.entries(affine.coefficients).map(([name, value]) => [
                name,
                value * factor
            ])
        ),
        constant: affine.constant * factor
    };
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
function usedOnlyAgainstPool(name, statements, poolArrays, poolVariables) {
    let valid = true;

    const visit = (node, allowed) => {
        if (!valid || node == null || typeof node !== "object") {
            return;
        }

        if (Array.isArray(node)) {
            node.forEach(item => visit(item, allowed));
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
            visitCondition(node.right);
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

function isIdentifier(node, name) {
    let current = node;

    while (current?.type === NodeTypes.GROUP_EXPRESSION) {
        current = current.expression;
    }

    return current?.type === NodeTypes.IDENTIFIER && current.name === name;
}

function targetName(target) {
    if (target?.type === NodeTypes.ACCESS) {
        return target.identifier?.name ?? null;
    }

    return target?.type === NodeTypes.IDENTIFIER
        ? target.name
        : null;
}

function walk(value, visitor) {
    if (Array.isArray(value)) {
        value.forEach(item => walk(item, visitor));
        return;
    }

    if (value == null || typeof value !== "object") {
        return;
    }

    if (typeof value.type === "string") {
        visitor(value);
    }

    for (const [key, item] of Object.entries(value)) {
        if (key !== "location" && item != null && typeof item === "object") {
            walk(item, visitor);
        }
    }
}
