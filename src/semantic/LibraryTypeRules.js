import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { walkAST } from "../ast/visitors/walkAST.js";
import { SemanticError } from "../errors/SemanticError.js";
import { isLibraryType } from "../standard-library/LibraryNames.js";
import { TypeArgument } from "../standard-library/memory/MemoryCatalog.js";
import { getStandardLibraryContract } from "../standard-library/StandardLibraryContracts.js";

/**
 * Un tipo, como `Entero32`, no es un valor: sólo se escribe donde una función lo
 * pide, y ahí no vale otra cosa.
 *
 * @param {any} ast
 * @param {(node: any) => any} getSymbol
 * @param {(error: SemanticError) => void} report
 */
export function checkLibraryTypes(ast, getSymbol, report) {
    walkAST(ast, (node, _owner, parent) => {
        if (node.type === N.FUNCTION_CALL && typeArgument(node, getSymbol) === TypeArgument.REQUIRED &&
            !namesType(node.arguments[0], getSymbol)) {
            report(SemanticError.typeExpected(node.arguments[0] ?? node, node.identifier.name));
        } else if (node.type === N.IDENTIFIER && namesType(node, getSymbol) &&
            !(parent?.type === N.FUNCTION_CALL && parent.arguments[0] === node && typeArgument(parent, getSymbol) != null)) {
            report(SemanticError.typeMisused(node));
        }
    });
}

/** El nombre de un tipo, y no una variable o una función del programa que se llama igual. */
export function namesType(node, getSymbol) {
    return node?.type === N.IDENTIFIER && isLibraryType(node.name) && isFromLibrary(getSymbol(node));
}

const isFromLibrary = symbol => symbol?.library != null && symbol.declarations.length === 0;

function typeArgument({ identifier }, getSymbol) {
    return isFromLibrary(getSymbol(identifier))
        ? getStandardLibraryContract(identifier.name)?.parameters?.[0]?.type
        : undefined;
}
