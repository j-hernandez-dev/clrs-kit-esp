import { SemanticSymbolKind } from "../semantic/SemanticSymbol.js";

/**
 * Indica si `identifier` es el punto donde se declara su variable con `let`.
 * Devuelve `null` cuando no hay modelo semántico que lo decida.
 */
export function declaresJavaScriptBinding(semanticModel, identifier) {
    const symbol =
        semanticModel?.getSymbol?.(identifier) ??
        null;

    if (symbol == null) {
        return null;
    }

    if (
        symbol.hasKind(SemanticSymbolKind.PARAMETER) ||
        symbol.hasKind(SemanticSymbolKind.FUNCTION)
    ) {
        return false;
    }

    const declaration = symbol.declarations.find(
        item => item.kind === SemanticSymbolKind.VARIABLE
    );

    return declaration?.node === identifier;
}

/** Identificador escrito por una asignación: la variable o el arreglo de un acceso. */
export function assignedIdentifier(target) {
    return target?.identifier ?? target;
}
