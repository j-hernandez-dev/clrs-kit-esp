import { NodeTypes as N } from "../../ast/core/NodeTypes.js";
import { CALLING, CHANGING, GIVING_ELEMENT, READING } from "../../standard-library/ArrayFunctions.js";
import { getStandardLibraryContract } from "../../standard-library/StandardLibraryContracts.js";
import { StandardLibraryReturnType } from "../../standard-library/StandardLibraryCatalog.js";

/**
 * Qué variables son de una función y cuáles de fuera. Asignar a un nombre, o usarlo en un ciclo, crea una variable de la función aunque
 * fuera haya otra que se llame igual; `leer`, en cambio, le da el valor a la de fuera.
 */

const isFunction = node => node.type === N.FUNCTION_DECLARATION;
const parametersOf = ({ parameters }) => parameters.map(({ identifier }) => identifier.name);

/** Recorre una función. `enter` dice si se entra en lo que contiene un nodo. */
function visit(node, enter, parent = null) {
    if (Array.isArray(node)) {
        node.forEach(item => visit(item, enter, parent));
    } else if (node !== null && typeof node === "object" && enter(node, parent)) {
        for (const [key, value] of Object.entries(node)) { if (key !== "location") { visit(value, enter, node); } }
    }
}

/** Las funciones que se declaran dentro de un código, pero no dentro de otra de ellas. */
export function innerFunctions(body) {
    const found = [];

    visit(body, node => {
        if (isFunction(node)) { found.push(node); }

        return !isFunction(node);
    });

    return found;
}

/** Los nombres que hay en unos sitios del código de una función, sin contar las que declara dentro. */
function targetNames(body, type, targetsOf) {
    const names = new Set();

    visit(body, node => {
        if (node.type === type) { targetsOf(node).filter(target => target.type === N.IDENTIFIER).forEach(({ name }) => names.add(name)); }

        return !isFunction(node);
    });

    return names;
}

const assignedNames = body => targetNames(body, N.ASSIGNMENT, node => [node.left]);
const readNames = body => targetNames(body, N.READ_STATEMENT, node => node.identifiers);

/** Las variables de una función, con sus parámetros. */
export const ownNames = declaration => new Set([...parametersOf(declaration), ...assignedNames(declaration.body)]);

/** Las variables de fuera que cambia una función, también por medio de las que declara dentro: las que lee. */
export function changedOutside(declaration) {
    const names = new Set([...readNames(declaration.body), ...innerFunctions(declaration.body).flatMap(inner => [...changedOutside(inner)])]);

    ownNames(declaration).forEach(name => names.delete(name));

    return names;
}

/** Los nombres que usa una función y no son suyos, también los de las funciones a las que llama. */
export function freeNames(declaration) {
    const names = new Set();

    visit(declaration.body, node => {
        if (isFunction(node)) {
            freeNames(node).forEach(name => names.add(name));

            return false;
        }
        if (node.type === N.IDENTIFIER) { names.add(node.name); }

        return true;
    });
    ownNames(declaration).forEach(name => names.delete(name));

    return names;
}

/** Lo que se asigna a cada variable en un código, o null si no es siempre lo mismo. */
export function singleValues(body) {
    const values = new Map();

    visit(body, node => {
        if (node.type === N.ASSIGNMENT && node.left.type === N.IDENTIFIER) {
            values.set(node.left.name, values.has(node.left.name) ? null : node.right);
        }

        return !isFunction(node);
    });
    [...readNames(body), ...innerFunctions(body).flatMap(inner => [...changedOutside(inner)])].forEach(name => values.set(name, null));

    return values;
}

/** Si una función cambia uno de sus parámetros. */
export const changesParameter = ({ body, parameters }, index) => singleValues(body).has(parameters[index].identifier.name);

const TAKES_ARRAY = new Set([...CHANGING, ...READING, ...CALLING, ...GIVING_ELEMENT]);

/** Si una función de la biblioteca recibe primero un arreglo. */
export const takesArray = name => TAKES_ARRAY.has(name);

/** Cuántos niveles de arreglos tiene al menos una variable de una función, por cómo se declara y cómo se usa. */
export function arrayRank(declaration, name) {
    let rank = declaration?.parameters.find(({ identifier }) => identifier.name === name)?.dimensions.length ?? 0;
    const isIt = node => node?.type === N.IDENTIFIER && node.name === name;

    visit(declaration?.body ?? [], node => {
        if (node.type === N.ACCESS && node.identifier.name === name) { rank = Math.max(rank, node.indexes.length); }
        if (node.type === N.FUNCTION_CALL && TAKES_ARRAY.has(node.identifier.name) && isIt(node.arguments[0]) ||
            node.type === N.ASSIGNMENT && isIt(node.left) && givesArray(node.right)) { rank = Math.max(rank, 1); }

        return true;
    });

    return rank;
}

const givesArray = node => node.type === N.ARRAY_EXPRESSION || node.type === N.FUNCTION_CALL &&
    getStandardLibraryContract(node.identifier.name)?.returnType === StandardLibraryReturnType.ARRAY;
