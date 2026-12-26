import { NodeTypes } from "../ast/core/NodeTypes.js";
import { SemanticSymbolKind } from "../semantic/SemanticSymbol.js";
import { getStandardLibraryContract } from "../standard-library/StandardLibraryContracts.js";
import { INTERNAL_NAME_MARK } from "./algebra/InternalNameMark.js";

/**
 * Funciones declaradas en el programa con el nombre de una función de la
 * biblioteca estándar o GUI. En CLRS gana la función del usuario.
 *
 * @param {object} ast Programa.
 * @returns {Set<string>}
 */
export function shadowedLibraryFunctions(ast) {
    return new Set(
        (ast?.statements ?? [])
            .filter(node =>
                node.type === NodeTypes.FUNCTION_DECLARATION &&
                getStandardLibraryContract(node.identifier.name) != null)
            .map(node => node.identifier.name)
    );
}

/**
 * Programa que analiza el motor de costos. Sin colisiones es el mismo AST.
 * Con colisiones es una copia donde cada identificador que nombra una función
 * del usuario, y no la de la biblioteca, lleva la marca interna; así, todas
 * las reglas del motor tratan esas llamadas como llamadas a la función del
 * usuario. El AST del documento no se modifica y las ubicaciones se conservan.
 *
 * El modelo semántico dice a qué se refiere cada identificador: en un programa
 * de varios archivos, el mismo nombre puede ser la función del usuario en uno
 * y la de la biblioteca en otro. Sin modelo decide el nombre: si el programa
 * declara la función, todas sus llamadas son a ella.
 *
 * @param {object} ast Programa.
 * @param {import("../semantic/SemanticModel.js").SemanticModel|null} [semanticModel]
 */
export function isolateShadowedFunctions(ast, semanticModel = null) {
    const declared = semanticModel == null
        ? shadowedLibraryFunctions(ast)
        : null;
    const isShadowed = declared == null
        ? (identifier, called) => namesUserFunction(semanticModel.getSymbol(identifier), called)
        : identifier => declared.has(identifier.name);
    const shadowed = new Set();

    walk(ast, (node, parent) => {
        if (
            node.type === NodeTypes.IDENTIFIER &&
            getStandardLibraryContract(node.name) != null &&
            isShadowed(node, parent?.type === NodeTypes.FUNCTION_CALL && parent.identifier === node)
        ) {
            shadowed.add(node);
        }
    });

    return shadowed.size === 0 ? ast : copyMarking(ast, shadowed);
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

function copyMarking(ast, shadowed) {
    const copy = structuredClone(ast);
    const originals = [];
    // Un nodo puede aparecer dos veces en el árbol: se marca una.
    const marked = new Set();
    let index = 0;

    // La copia tiene los mismos nodos en el mismo orden.
    walk(ast, node => originals.push(node));
    walk(copy, node => {
        if (shadowed.has(originals[index])) {
            marked.add(node);
        }
        index += 1;
    });

    for (const identifier of marked) {
        identifier.name += INTERNAL_NAME_MARK;
    }

    return copy;
}
