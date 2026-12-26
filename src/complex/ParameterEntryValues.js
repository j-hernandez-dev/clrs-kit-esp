import { NodeTypes } from "../ast/core/NodeTypes.js";
import { INTERNAL_NAME_MARK } from "./algebra/InternalNameMark.js";
import { collectWrittenNames } from "./iteration/LoopControlVariables.js";

/**
 * Separa el valor de entrada de un parámetro de su valor actual.
 *
 * En las expresiones de costo el nombre de un parámetro es una medida de la
 * entrada. Si la función lo reasigna (`n = Piso(n / 2)`), ese mismo nombre
 * designa además su valor en cada vuelta, después de un ciclo o al unir dos
 * ramas, y un costo sobre el valor actual se leería como uno sobre la
 * entrada. El motor analiza entonces la función equivalente que copia el
 * parámetro antes de la primera instrucción que lo cambia:
 *
 *     F(n)                       F(n₀)
 *         si n < 0                   si n₀ < 0
 *             retornar 0                 retornar 0
 *         mientras n > 1             n = n₀
 *             n = Piso(n / 2)        mientras n > 1
 *                                        n = Piso(n / 2)
 *
 * `n` pasa a ser una variable local, cuyo valor sólo se expresa con la entrada
 * cuando hay una relación demostrada. La copia no cuesta nada y no aparece en
 * el informe. El AST del documento no se modifica: se comparten los nodos que
 * no cambian y las copias conservan sus ubicaciones.
 *
 * @param {any} ast Programa.
 */
export function separateEntryValues(ast) {
    const statements = ast.statements.map(node =>
        node.type === NodeTypes.FUNCTION_DECLARATION ? withEntryCopies(node) : node
    );

    return statements.every((node, index) => node === ast.statements[index])
        ? ast
        : { ...ast, statements };
}

/** Copia del valor de entrada que añade el motor: no es trabajo del programa. */
export function isEntryCopy(statement) {
    return statement?.entryCopy === true;
}

/** Nombre que lleva el valor de entrada de `name` en la función analizada. */
export function entryNameOf(functionNode, name) {
    const entry = name + INTERNAL_NAME_MARK;

    return functionNode.parameters.some(parameter => parameter.identifier?.name === entry)
        ? entry
        : name;
}

function withEntryCopies(node) {
    const written = collectWrittenNames(node.body);
    let statements = node.body.statements;
    const parameters = (node.parameters ?? []).map(parameter => {
        const name = parameter.identifier?.name;

        if (name == null || !written.has(name)) {
            return parameter;
        }

        const entry = name + INTERNAL_NAME_MARK;

        statements = copyBeforeFirstWrite(statements, parameter.identifier, entry);

        return { ...parameter, identifier: { ...parameter.identifier, name: entry } };
    });

    return statements === node.body.statements
        ? node
        : { ...node, parameters, body: { ...node.body, statements } };
}

/**
 * Hasta la primera escritura, leer el parámetro es leer su valor de entrada.
 * Si esa escritura es una asignación directa, su lado derecho también.
 */
function copyBeforeFirstWrite(statements, identifier, entry) {
    const { name } = identifier;
    const index = statements.findIndex(statement => collectWrittenNames(statement).has(name));
    const before = statements.slice(0, index).map(statement => renamed(statement, name, entry));
    const first = statements[index];

    if (first.type === NodeTypes.ASSIGNMENT && first.left.type === NodeTypes.IDENTIFIER) {
        return [
            ...before,
            { ...first, right: renamed(first.right, name, entry) },
            ...statements.slice(index + 1)
        ];
    }

    return [
        ...before,
        {
            type: NodeTypes.ASSIGNMENT,
            left: identifier,
            right: { ...identifier, name: entry },
            location: first.location,
            entryCopy: true
        },
        ...statements.slice(index)
    ];
}

/** El mismo nodo si no menciona `name`; si no, una copia con el nombre nuevo. */
function renamed(node, name, replacement) {
    if (Array.isArray(node)) {
        const items = node.map(item => renamed(item, name, replacement));

        return items.every((item, index) => item === node[index]) ? node : items;
    }

    if (node == null || typeof node !== "object") {
        return node;
    }

    if (node.type === NodeTypes.IDENTIFIER) {
        return node.name === name ? { ...node, name: replacement } : node;
    }

    let copy = node;

    for (const [key, value] of Object.entries(node)) {
        const item = key === "location" ? value : renamed(value, name, replacement);

        if (item !== value) {
            copy = copy === node ? { ...node } : copy;
            copy[key] = item;
        }
    }

    return copy;
}
