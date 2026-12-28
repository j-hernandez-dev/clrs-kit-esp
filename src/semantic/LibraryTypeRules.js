import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { walkAST } from "../ast/visitors/walkAST.js";
import { SemanticError } from "../errors/SemanticError.js";
import { isLibraryType, MemoryFunctionName } from "../standard-library/LibraryNames.js";
import { TypeArgument } from "../standard-library/memory/MemoryCatalog.js";
import { getStandardLibraryContract } from "../standard-library/StandardLibraryContracts.js";
import { isAmbiguousStructure, isStructure } from "./SemanticSymbol.js";

/**
 * Un tipo, como `Entero32` o una estructura, no es un valor: sólo se escribe donde
 * una función lo pide, y ahí no vale otra cosa.
 *
 * @param {any} ast
 * @param {(node: any) => any} getSymbol
 * @param {(error: SemanticError) => void} report
 */
export function checkLibraryTypes(ast, getSymbol, report) {
    walkAST(ast, (node, _owner, parent) => {
        if (node.type === N.FUNCTION_CALL && typeArgument(node, getSymbol) === TypeArgument.REQUIRED) {
            const [argument] = node.arguments;

            // De un nombre que no existe ya se avisó, y de un argumento que falta avisa `checkCalls`.
            if (argument !== undefined && !namesType(argument, getSymbol) && !(argument.type === N.IDENTIFIER && getSymbol(argument) == null)) {
                report(SemanticError.typeExpected(argument, node.identifier.name));
            }
        } else if (node.type === N.IDENTIFIER && namesType(node, getSymbol) &&
            !isAmbiguousStructure(getSymbol(node)) && !expectsType(node, parent, getSymbol)) {
            report(SemanticError.typeMisused(node, { isStructure: isStructure(getSymbol(node)) }));
        }
    });
}

/** El nombre de un tipo o de una estructura, y no una variable o una función del programa que se llama igual. */
function namesType(node, getSymbol) {
    return node?.type === N.IDENTIFIER &&
        (isStructure(getSymbol(node)) || (isLibraryType(node.name) && isFromLibrary(getSymbol(node))));
}

/** Lo que sigue a un punto, y el campo de `Desplazamiento`, lo revisa `checkFields`. */
function expectsType(node, parent, getSymbol) {
    switch (parent?.type) {
        case N.STRUCTURE_DECLARATION:
        case N.STRUCTURE_FIELD:
        case N.METHOD_HEADER:
        case N.FIELD_ACCESS:
            return true;
        case N.METHOD_CALL:
            return parent.object === node;
        case N.FUNCTION_CALL:
            return parent.arguments[0] === node &&
                (typeArgument(parent, getSymbol) != null || namesLibrary(parent.identifier, getSymbol, MemoryFunctionName.OFFSET));
        default:
            return false;
    }
}

/** Un nombre de una biblioteca, y no uno del programa que se llama igual. */
export const isFromLibrary = symbol => symbol?.library != null && symbol.declarations.length === 0;

/** Si un identificador es esa función de una biblioteca, y no una del programa que se llama igual. */
export function namesLibrary(identifier, getSymbol, name) {
    return identifier.name === name && isFromLibrary(getSymbol(identifier));
}

function typeArgument({ identifier }, getSymbol) {
    return isFromLibrary(getSymbol(identifier))
        ? getStandardLibraryContract(identifier.name)?.parameters?.[0]?.type
        : undefined;
}
