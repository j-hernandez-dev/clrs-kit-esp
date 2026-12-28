import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { lengthSymbol, MemoryFunctionName as M, StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { getStandardLibraryDefinition } from "../../standard-library/StandardLibraryCatalog.js";
import { isComparison } from "../ir/ComparisonOperators.js";
import { evaluatedEntries, skipsRight, walkEvaluated } from "../ir/ExpressionEvaluation.js";
import { countArgument } from "../memory/MemoryCallContracts.js";
import { isMemoryCall, MemoryName } from "../memory/MemoryNames.js";
import { createFunctionIR } from "../ir/FunctionIR.js";
import { isIdentifier, unwrapGroup } from "../ir/SemanticExpression.js";
import { isEntryCopy } from "../ParameterEntryValues.js";
import { growingMeasures } from "./LowerBounds.js";

/** Papel de cada parámetro de una función: tamaño, arreglo de datos, valor buscado, bandera… */

export const READ_ONLY_CALL_NAMES = Object.freeze([
    S.LENGTH, S.INDEX_OF, S.CONTAINS, S.SUM, S.COPY, S.MEAN, S.VARIANCE, S.MEDIAN, S.JOIN,
    M.SIZE, M.ALIGNMENT, M.OFFSET, M.COMPARE, M.FIND, M.COUNT_OWNERS, M.IS_ALIVE, M.IN_USE, M.PEAK
]);

const READ_ONLY_CALLS = new Set(READ_ONLY_CALL_NAMES);

/** Ordenar o invertir cambia de sitio los elementos, no su valor. */
const MOVING_CALLS = new Set([S.SORT, S.REVERSE]);

function isCopyOfArray(node) {
    return node?.type === NodeTypes.FUNCTION_CALL && node.identifier.name === S.COPY &&
        node.arguments[0]?.type === NodeTypes.IDENTIFIER;
}

// Un argumento que sólo llega a parámetros de valor (p. ej. un selector)
// no se convierte en tamaño por cruzar una llamada. Las aristas recursivas
// o sin resumen conservan la clasificación prudente anterior.
export function functionInputs(functions, controlFlow, measuredBy = () => [], references = null) {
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
        const inputs = analyzeFunctionInputs(node, flow?.ir, {
            valueArguments: positions, elementMovers: movers, measured: measuredBy(node.identifier.name), references
        });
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
 * su recursión. `references`: con qué otros nombres se llega a cada arreglo.
 */
export function analyzeFunctionInputs(
    functionNode,
    ir = createFunctionIR(functionNode),
    { valueArguments = null, elementMovers = null, measured = [], references = null } = {}
) {
    const parameters = functionNode?.parameters ?? [];
    // Escribir en un arreglo cambia lo que se lee con cualquiera de sus nombres.
    const namesOf = (node, options) => new Set([
        ...(targetName(node) == null ? [] : [targetName(node)]),
        ...(references?.readersOf(node, options) ?? [])
    ]);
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
                for (const name of target.type === NodeTypes.ACCESS ? namesOf(target) : [targetName(target)]) {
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
            // Lo que cambia por otro camino que sus argumentos: un arreglo global o un bloque de memoria.
            for (const name of references?.changedBy(node) ?? []) {
                calledArrays.add(name);
                refilledArrays.add(name);
            }
            (node.arguments ?? []).forEach((argument, index) => {
                if (isPassThrough(functionNode, node, index)) {
                    return;
                }

                const received = argument.type === NodeTypes.IDENTIFIER || references != null
                    ? namesOf(argument, { isArgument: true })
                    : [];
                const isMover = MOVING_CALLS.has(node.identifier.name) ||
                    elementMovers?.get(node.identifier.name)?.has(index);

                for (const name of received) {
                    calledArrays.add(name);

                    if (!isMover) {
                        refilledArrays.add(name);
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

            if (target.type === NodeTypes.ACCESS) {
                const affected = isPoolValue(assignment.right, poolArrays, poolVariables)
                    ? []
                    : [...namesOf(target)].filter(item => poolArrays.has(item));

                affected.forEach(item => poolArrays.delete(item));
                changed ||= affected.length > 0;
                continue;
            }

            const copied = isCopyOfArray(assignment.right) ? assignment.right.arguments[0].name : null;
            const isArrayTarget =
                copied != null ||
                assignment.right?.type === NodeTypes.ARRAY_EXPRESSION;
            const set = isArrayTarget ? poolArrays : poolVariables;

            if (!set.has(name)) {
                continue;
            }

            const valid = copied != null
                ? poolArrays.has(copied)
                : isArrayTarget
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
    // Un puntero que sólo sirve para llegar a la memoria no decide nada por sí mismo.
    const decisive = new Set();
    const rememberDecisive = node => {
        if (node == null || typeof node !== "object") return;
        if (node.type === NodeTypes.IDENTIFIER) decisive.add(node.name);
        if ([MemoryName.CONTENTS, MemoryName.STORED].includes(node.identifier?.name)) {
            return node.indexes.filter(index => index.type !== NodeTypes.IDENTIFIER).forEach(rememberDecisive);
        }
        for (const [key, value] of evaluatedEntries(node)) if (key !== "location") rememberDecisive(value);
    };
    rememberDecisive(statements);

    return Object.freeze({
        unusedParameters: new Set([...scalarParameters].filter(name => !decisive.has(name))),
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

/**
 * Medidas de entrada: parámetros usados como tamaños y longitudes de los
 * arreglos de entrada. Crecen sin límite con la entrada.
 */
function isInputMeasure(name, { sizeParameters, arrayParameters }) {
    return sizeParameters.has(name) ||
        [...arrayParameters].some(array => lengthSymbol(array) === name);
}

export function isPoolValue(node, poolArrays, poolVariables) {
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
            isComparison(node.operator)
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

        if (node.type === NodeTypes.FUNCTION_CALL && isMemoryCall(node.identifier.name)) {
            add(countArgument(node));
        } else if (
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
