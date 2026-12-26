import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { walkAST } from "../../ast/visitors/walkAST.js";
import { SemanticSymbolKind } from "../SemanticSymbol.js";
import { GUI_CONTRACT } from "../../standard-library/gui/GuiContract.js";
import { LibraryModule } from "../../standard-library/LibraryNames.js";
import { getStandardLibraryContract } from "../../standard-library/StandardLibraryContracts.js";

export function resolvedGuiDefinition(node, model) {
    if (node?.type !== NodeTypes.FUNCTION_CALL) { return null; }
    return resolvedGuiIdentifierDefinition(node.identifier, model);
}

export function resolvedGuiIdentifierDefinition(identifier, model) {
    const symbol = model.getSymbol(identifier);
    if (!symbol?.hasKind(SemanticSymbolKind.BUILTIN) || symbol.declarations.length !== 0) { return null; }
    const definition = getStandardLibraryContract(symbol.name);
    return definition?.requiresGui ? definition : null;
}

/**
 * El programa necesita GTK si incluye la biblioteca GUI, de forma directa o a
 * través de otro archivo, aunque no llame a sus funciones. Las llamadas dicen
 * qué funciones se emiten y se comprueban.
 */
export function detectGuiUsage(ast, semanticModel) {
    const calls = [];
    const requiresGui = semanticModel.librariesFrom().has(LibraryModule.GUI);
    // Sin la biblioteca, ningún nombre del programa puede ser una de sus funciones.
    if (requiresGui) {
        walkAST(ast, node => {
            const definition = resolvedGuiDefinition(node, semanticModel);
            if (definition) { calls.push(Object.freeze({ node, definition })); }
        });
    }
    return Object.freeze({ requiresGui,
        capabilities: Object.freeze(requiresGui ? [GUI_CONTRACT.capability] : []),
        // Dónde se incluye la biblioteca en el archivo analizado.
        location: requiresGui ? guiIncludeLocation(ast, semanticModel.linkage) : null,
        functionNames: Object.freeze([...new Set(calls.map(call => call.definition.name))]),
        calls: Object.freeze(calls) });
}

function guiIncludeLocation(ast, linkage) {
    const own = ast.includes?.find(include => include.path?.value === LibraryModule.GUI);
    if (own) { return own.path.location; }
    const unit = linkage?.units.find(item => item.includes.some(record => record.library === LibraryModule.GUI));
    return linkage?.entryOf(unit?.id)?.path.location ?? null;
}
