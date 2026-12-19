import { NodeTypes } from "../../ast/core/NodeTypes.js";
import {
    collectIdentifierNames,
    collectWrittenNames
} from "./LoopControlVariables.js";

/**
 * Argumento de conteo para un límite que crece pagado con marcas nuevas.
 *
 * En una búsqueda en anchura, `mientras cabeza < final` avanza `cabeza` en
 * cada vuelta y `final` crece al encolar un vértice:
 *
 *     si G[u][v] == 1 y no visitado[v]
 *         visitado[v] = VERDAD
 *         cola[final] = v
 *         final = final + 1
 *
 * Cada incremento de `final` ocurre en una rama que exige `no visitado[v]`
 * y marca `visitado[v]` en la misma rama, y nada desmarca: cada incremento
 * consume una casilla distinta del arreglo de marcas. Si `v` recorre un
 * rango fijo `[lo, hi]` (un `para` cuyos extremos el ciclo no cambia), a lo
 * sumo hay `hi - lo + 1` incrementos en todo el ciclo, así que el límite
 * nunca pasa de su valor inicial más esa cantidad.
 *
 * Condiciones (todas sintácticas, para que el conteo valga sin más hechos):
 *
 * - toda escritura del límite en el cuerpo es `t = t + 1`, en el bloque
 *   directo de una rama cuya condición es una conjunción con el átomo
 *   `no M[v]` (o `M[v] == FALSO`) y que también hace `M[v] = VERDAD`;
 * - `v` es la variable de un `para` que encierra esa rama, con extremos que
 *   el ciclo no escribe y sin escrituras de `v` en su cuerpo;
 * - `M` es un arreglo local creado con un literal, que sólo aparece como
 *   `M[...]` (o en `retornar M`) en toda la función: no hay alias ni
 *   llamadas que lo cambien, y dentro del ciclo sus elementos sólo reciben
 *   `VERDAD`.
 *
 * Devuelve las ramas que pagan los incrementos y la expresión (AST) del
 * máximo del límite, o `null`.
 */
export function analyzeCountingBound(functionNode, loop, boundName) {
    if (functionNode == null || loop?.body == null || boundName == null) {
        return null;
    }

    const sites = [];
    let valid = true;

    visitWithAncestors(loop.body, [], (node, ancestors) => {
        if (!valid || !isAssignmentTo(node, boundName)) {
            return;
        }

        const site = paidIncrement(node, ancestors, boundName, loop, functionNode);

        if (site == null) {
            valid = false;
            return;
        }

        sites.push(site);
    });

    if (!valid || sites.length === 0) {
        return null;
    }

    const capacity = sites
        .map(site => site.capacity)
        .reduce((sum, term) => binary("+", sum, term));

    return Object.freeze({
        sites: Object.freeze(sites.map(site => site.branch)),
        arrays: Object.freeze([...new Set(sites.map(site => site.array))]),
        maximum: binary("+", identifier(boundName), capacity)
    });
}

function paidIncrement(assignment, ancestors, boundName, loop, functionNode) {
    if (!isIncrementByOne(assignment, boundName)) {
        return null;
    }

    // La rama inmediata: el bloque que contiene la asignación es el de una
    // rama de un `si`.
    const block = ancestors.at(-1);
    const branchOwner = ancestors.at(-2);

    if (block?.type !== NodeTypes.BLOCK || branchOwner?.type !== NodeTypes.IF_STATEMENT) {
        return null;
    }

    const condition = branchCondition(branchOwner, block);

    if (condition == null) {
        return null;
    }

    const increments = block.statements.filter(statement =>
        isAssignmentTo(statement, boundName)
    );

    if (increments.length !== 1) {
        return null;
    }

    for (const atom of conjunctionAtoms(condition)) {
        const mark = unmarkedAccess(atom);

        if (mark == null) {
            continue;
        }

        const marks = block.statements.some(statement =>
            statement.type === NodeTypes.ASSIGNMENT &&
            sameAccess(statement.left, mark) &&
            isTrue(statement.right)
        );
        const range = enclosingRange(mark.index, ancestors, loop);

        if (
            marks &&
            range != null &&
            onlyMarkedInLoop(mark.array, loop) &&
            isPrivateArray(mark.array, functionNode)
        ) {
            return {
                branch: condition,
                array: mark.array,
                capacity: binary(
                    "+",
                    binary("-", range.high, range.low),
                    number(1)
                )
            };
        }
    }

    return null;
}

function branchCondition(ifNode, block) {
    if (ifNode.thenBlock === block) {
        return ifNode.condition;
    }

    return (ifNode.elseIfBranches ?? []).find(branch =>
        branch.block === block
    )?.condition ?? null;
}

function conjunctionAtoms(condition) {
    if (
        condition?.type === NodeTypes.LOGICAL_EXPRESSION &&
        condition.operator === "&&"
    ) {
        return [
            ...conjunctionAtoms(condition.left),
            ...conjunctionAtoms(condition.right)
        ];
    }

    return condition?.type === NodeTypes.GROUP_EXPRESSION
        ? conjunctionAtoms(condition.expression)
        : [condition];
}

/**
 * `no M[v]` o `M[v] == FALSO`: el acceso con un índice que es una variable.
 */
export function unmarkedAccess(atom) {
    let access = null;

    if (atom?.type === NodeTypes.LOGICAL_NOT) {
        access = atom.operand;
    } else if (
        atom?.type === NodeTypes.BINARY_EXPRESSION &&
        atom.operator === "=="
    ) {
        access = isFalse(atom.right)
            ? atom.left
            : isFalse(atom.left)
                ? atom.right
                : null;
    }

    if (
        access?.type !== NodeTypes.ACCESS ||
        access.identifier?.type !== NodeTypes.IDENTIFIER ||
        access.indexes?.length !== 1 ||
        access.indexes[0]?.type !== NodeTypes.IDENTIFIER
    ) {
        return null;
    }

    return {
        array: access.identifier.name,
        index: access.indexes[0].name,
        node: access
    };
}

function sameAccess(node, mark) {
    return (
        node?.type === NodeTypes.ACCESS &&
        node.identifier?.name === mark.array &&
        node.indexes?.length === 1 &&
        node.indexes[0]?.type === NodeTypes.IDENTIFIER &&
        node.indexes[0].name === mark.index
    );
}

/**
 * Rango del `para` (dentro del ciclo) cuya variable es el índice.
 */
function enclosingRange(variable, ancestors, loop) {
    const written = collectWrittenNames(loop.body);

    for (const node of [...ancestors].reverse()) {
        if (
            node?.type !== NodeTypes.FOR_STATEMENT ||
            node.initializer?.left?.name !== variable
        ) {
            continue;
        }

        const range = forRange(node);

        if (
            range == null ||
            collectWrittenNames(node.body).has(variable) ||
            [range.low, range.high].some(end =>
                [...collectIdentifierNames(end)].some(name => written.has(name))
            )
        ) {
            return null;
        }

        return range;
    }

    return null;
}

function forRange(node) {
    const variable = node.initializer?.left?.name;
    const condition = node.condition;
    const increment = node.increment?.right;

    if (
        condition?.type !== NodeTypes.BINARY_EXPRESSION ||
        condition.left?.type !== NodeTypes.IDENTIFIER ||
        condition.left.name !== variable ||
        increment?.type !== NodeTypes.BINARY_EXPRESSION ||
        increment.left?.name !== variable ||
        increment.right?.type !== NodeTypes.NUMBER_LITERAL ||
        Number(increment.right.value) !== 1
    ) {
        return null;
    }

    if (condition.operator === "<=" && increment.operator === "+") {
        return { low: node.initializer.right, high: condition.right };
    }

    if (condition.operator === ">=" && increment.operator === "-") {
        return { low: condition.right, high: node.initializer.right };
    }

    return null;
}

/**
 * Dentro del ciclo, los elementos del arreglo sólo reciben `VERDAD`.
 */
function onlyMarkedInLoop(array, loop) {
    let valid = true;

    visitWithAncestors(loop.body, [], node => {
        if (
            node.type === NodeTypes.ASSIGNMENT &&
            node.left?.type === NodeTypes.ACCESS &&
            node.left.identifier?.name === array &&
            !isTrue(node.right)
        ) {
            valid = false;
        }

        if (
            node.type === NodeTypes.READ_STATEMENT &&
            (node.identifiers ?? []).some(target =>
                target?.type === NodeTypes.ACCESS &&
                target.identifier?.name === array
            )
        ) {
            valid = false;
        }
    });

    return valid;
}

/**
 * Arreglo local creado con un literal que nunca se nombra sin índice (salvo
 * en `retornar M`): ningún otro nombre ni otra función lo comparte.
 */
export function isPrivateArray(array, functionNode) {
    if ((functionNode.parameters ?? []).some(parameter =>
        parameter.identifier?.name === array
    )) {
        return false;
    }

    let created = false;
    let shared = false;

    visitWithAncestors(functionNode.body, [], (node, ancestors) => {
        if (node.type !== NodeTypes.IDENTIFIER || node.name !== array) {
            return;
        }

        const parent = ancestors.at(-1);

        if (parent?.type === NodeTypes.ACCESS && parent.identifier === node) {
            return;
        }

        if (
            parent?.type === NodeTypes.ASSIGNMENT &&
            parent.left === node
        ) {
            if (parent.right?.type === NodeTypes.ARRAY_EXPRESSION) {
                created = true;
            } else {
                shared = true;
            }

            return;
        }

        if (
            parent?.type === NodeTypes.RETURN_STATEMENT &&
            parent.expression === node
        ) {
            return;
        }

        shared = true;
    });

    return created && !shared;
}

function isIncrementByOne(node, name) {
    const right = node.right;

    return (
        right?.type === NodeTypes.BINARY_EXPRESSION &&
        right.operator === "+" &&
        (
            (
                right.left?.type === NodeTypes.IDENTIFIER &&
                right.left.name === name &&
                isOne(right.right)
            ) ||
            (
                right.right?.type === NodeTypes.IDENTIFIER &&
                right.right.name === name &&
                isOne(right.left)
            )
        )
    );
}

function isAssignmentTo(node, name) {
    return (
        node?.type === NodeTypes.ASSIGNMENT &&
        node.left?.type === NodeTypes.IDENTIFIER &&
        node.left.name === name
    ) || (
        node?.type === NodeTypes.READ_STATEMENT &&
        (node.identifiers ?? []).some(target =>
            target?.type === NodeTypes.IDENTIFIER && target.name === name
        )
    );
}

function isOne(node) {
    return node?.type === NodeTypes.NUMBER_LITERAL && Number(node.value) === 1;
}

function isTrue(node) {
    return node?.type === NodeTypes.BOOLEAN_LITERAL && node.value === "TRUE";
}

function isFalse(node) {
    return node?.type === NodeTypes.BOOLEAN_LITERAL && node.value === "FALSE";
}

function identifier(name) {
    return { type: NodeTypes.IDENTIFIER, name };
}

function number(value) {
    return { type: NodeTypes.NUMBER_LITERAL, value };
}

function binary(operator, left, right) {
    return { type: NodeTypes.BINARY_EXPRESSION, operator, left, right };
}

function visitWithAncestors(node, ancestors, visitor) {
    if (node == null || typeof node !== "object") {
        return;
    }

    if (Array.isArray(node)) {
        node.forEach(item => visitWithAncestors(item, ancestors, visitor));
        return;
    }

    if (typeof node.type === "string") {
        visitor(node, ancestors);
    }

    const next = typeof node.type === "string" ? [...ancestors, node] : ancestors;

    for (const [key, value] of Object.entries(node)) {
        if (key === "location") {
            continue;
        }

        visitWithAncestors(value, next, visitor);
    }
}
