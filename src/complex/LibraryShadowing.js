import { NodeTypes } from "../ast/core/NodeTypes.js";
import { getStandardLibraryContract } from "../standard-library/StandardLibraryContracts.js";
import { SHADOWED_NAME_MARK } from "./algebra/ShadowedNameMark.js";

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
 * Con colisiones es una copia donde cada identificador con el nombre de una
 * función ocultada lleva la marca interna; así, todas las reglas del motor
 * tratan esas llamadas como llamadas a la función del usuario. El AST del
 * documento no se modifica y las ubicaciones se conservan.
 */
export function isolateShadowedFunctions(ast) {
    const names = shadowedLibraryFunctions(ast);

    if (names.size === 0) {
        return ast;
    }

    const copy = structuredClone(ast);
    markIdentifiers(copy, names);
    return copy;
}

function markIdentifiers(node, names) {
    if (Array.isArray(node)) {
        node.forEach(item => markIdentifiers(item, names));
        return;
    }
    if (node == null || typeof node !== "object") {
        return;
    }
    if (node.type === NodeTypes.IDENTIFIER && names.has(node.name)) {
        node.name += SHADOWED_NAME_MARK;
    }
    for (const [key, value] of Object.entries(node)) {
        if (key !== "location") markIdentifiers(value, names);
    }
}
