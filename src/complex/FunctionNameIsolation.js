import { NodeTypes } from "../ast/core/NodeTypes.js";
import { SemanticSymbolKind } from "../semantic/SemanticSymbol.js";
import { getStandardLibraryContract } from "../standard-library/StandardLibraryContracts.js";
import { INTERNAL_NAME_MARK } from "./algebra/InternalNameMark.js";
import { isCostName } from "./algebra/CostName.js";
import { isInternalCall } from "./algebra/InternalCall.js";

function declaredFunctions(ast) {
    return new Set(
        (ast?.statements ?? [])
            .filter(node => node.type === NodeTypes.FUNCTION_DECLARATION)
            .map(node => node.identifier.name)
    );
}

/**
 * Un nombre de función que dentro del motor designa otra cosa: una de la
 * biblioteca (en CLRS gana la del usuario), una operación interna o, si empieza
 * por `T`, el costo de otra (`TAREA` es el de `AREA`).
 */
function isAmbiguous(name) {
    return isCostName(name) || isInternalCall(name) || getStandardLibraryContract(name) != null;
}

/**
 * Programa que analiza el motor de costos. Sin nombres ambiguos es el mismo AST.
 * Con ellos es una copia donde cada identificador que nombra así una función del
 * usuario lleva delante la marca interna: todas las reglas del motor tratan sus
 * llamadas como llamadas a esa función. El AST del documento no se modifica y las
 * ubicaciones se conservan.
 *
 * El modelo semántico dice a qué se refiere cada identificador: en un programa
 * de varios archivos, el mismo nombre puede ser la función del usuario en uno
 * y la de la biblioteca en otro. Sin modelo decide el nombre: si el programa
 * declara la función, todas sus llamadas son a ella.
 *
 * @param {object} ast Programa.
 * @param {import("../semantic/SemanticModel.js").SemanticModel|null} [semanticModel]
 */
export function isolateFunctionNames(ast, semanticModel = null) {
    const declared = semanticModel == null
        ? declaredFunctions(ast)
        : null;
    const isOwn = declared == null
        ? (identifier, called) => namesUserFunction(semanticModel.getSymbol(identifier), called)
        : identifier => declared.has(identifier.name);
    const ambiguous = new Set();

    walk(ast, (node, parent) => {
        if (
            node.type === NodeTypes.IDENTIFIER &&
            isAmbiguous(node.name) &&
            isOwn(node, parent?.type === NodeTypes.FUNCTION_CALL && parent.identifier === node)
        ) {
            ambiguous.add(node);
        }
    });

    return ambiguous.size === 0 ? ast : copyMarking(ast, ambiguous);
}

/** Una función propia, o una variable que se llama como función. */
function namesUserFunction(symbol, called) {
    return symbol != null && symbol.library == null &&
        (called || symbol.hasKind(SemanticSymbolKind.FUNCTION));
}

function walk(node, visit, parent = null) {
    if (Array.isArray(node)) {
        node.forEach(item => walk(item, visit, parent));
        return;
    }
    if (node == null || typeof node !== "object") {
        return;
    }
    visit(node, parent);
    for (const [key, value] of Object.entries(node)) {
        if (key !== "location") walk(value, visit, node);
    }
}

function copyMarking(ast, identifiers) {
    const copy = structuredClone(ast);
    const originals = [];
    // Un nodo puede aparecer dos veces en el árbol: se marca una.
    const marked = new Set();
    let index = 0;

    // La copia tiene los mismos nodos en el mismo orden.
    walk(ast, node => originals.push(node));
    walk(copy, node => {
        if (identifiers.has(originals[index])) {
            marked.add(node);
        }
        index += 1;
    });

    for (const identifier of marked) {
        identifier.name = INTERNAL_NAME_MARK + identifier.name;
    }

    return copy;
}
