import { NodeTypes } from "../../ast/core/NodeTypes.js";

/**
 * Funciones que no cambian la longitud de los arreglos que reciben.
 *
 * Una función conserva las longitudes si no reasigna como un todo ni lee
 * (`leer`) sus arreglos parámetro y si cada arreglo que pasa a otra función
 * va a `LONG` o a otra función que también las conserva. Escribir elementos
 * no cuenta: como en el resto del análisis, se supone que las escrituras
 * caen dentro del arreglo.
 *
 * Se calcula como el mayor punto fijo: una recursión que sólo escribe
 * elementos (quicksort, ordenamiento por mezcla) conserva las longitudes.
 */
const READ_ONLY = new Set(["LONG"]);

export function lengthPreservingFunctions(ast) {
    const functions = new Map(
        (ast?.statements ?? [])
            .filter(statement => statement.type === NodeTypes.FUNCTION_DECLARATION)
            .map(node => [node.identifier?.name, node])
    );
    const preserving = new Set(
        [...functions].filter(([, node]) => locallyPreserving(node)).map(([name]) => name)
    );
    let changed = true;

    while (changed) {
        changed = false;

        for (const name of [...preserving]) {
            const calls = arrayCalls(functions.get(name));

            if (calls.some(callee =>
                !READ_ONLY.has(callee) && !preserving.has(callee)
            )) {
                preserving.delete(name);
                changed = true;
            }
        }
    }

    return preserving;
}

function locallyPreserving(node) {
    const arrays = new Set(
        (node.parameters ?? [])
            .filter(parameter => (parameter.dimensions?.length ?? 0) > 0)
            .map(parameter => parameter.identifier?.name)
            .filter(Boolean)
    );
    let preserving = true;

    visit(node.body, current => {
        if (
            current.type === NodeTypes.ASSIGNMENT &&
            current.left?.type === NodeTypes.IDENTIFIER &&
            arrays.has(current.left.name)
        ) {
            preserving = false;
        }

        if (current.type === NodeTypes.READ_STATEMENT) {
            for (const target of current.identifiers ?? current.targets ?? []) {
                const name = target?.type === NodeTypes.ACCESS
                    ? target.identifier?.name
                    : target?.name;

                if (arrays.has(name)) {
                    preserving = false;
                }
            }
        }
    });

    return preserving;
}

/**
 * Funciones a las que el cuerpo pasa algún arreglo (por nombre).
 */
function arrayCalls(node) {
    const callees = [];

    visit(node?.body, current => {
        if (
            current.type === NodeTypes.FUNCTION_CALL &&
            (current.arguments ?? []).some(argument =>
                argument?.type === NodeTypes.IDENTIFIER
            )
        ) {
            callees.push(current.identifier?.name);
        }
    });

    return callees;
}

function visit(value, visitor) {
    if (Array.isArray(value)) {
        value.forEach(item => visit(item, visitor));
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
            visit(item, visitor);
        }
    }
}
