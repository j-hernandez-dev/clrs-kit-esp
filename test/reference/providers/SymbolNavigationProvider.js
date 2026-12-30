import { getSemanticNavigationIndex, SemanticSymbolKind, STRUCTURE_FIELD_KIND } from "../../../src/api/host/language.js";
import { createVSCodeLocation, createVSCodeRange, toLanguagePosition } from "../../../extension/adapters/VSCodeLocations.js";
import { DocumentProvider } from "./DocumentProvider.js";

/**
 * Adapta el índice semántico a los símbolos y la navegación de VS Code. Responde
 * también si el programa tiene errores semánticos; con uno de sintaxis no hay
 * símbolos que ubicar.
 */
export class CLRSSymbolNavigationProvider extends DocumentProvider {

    provideDocumentSymbols(document) {
        return this.#navigate(document, [], index =>
            index.localDocumentSymbols.map(symbol => this.createDocumentSymbol(document, symbol)));
    }

    provideDefinition(document, position) {
        return this.#navigate(document, null, index => {
            const definitions = index.getDefinitionsAt(toLanguagePosition(position))
                .map(({ location }) => createVSCodeLocation(this.vscode, document, location));

            return definitions.length > 1 ? definitions : definitions[0] ?? null;
        });
    }

    provideReferences(document, position, context = {}) {
        return this.#navigate(document, [], index => index
            .getReferencesAt(toLanguagePosition(position), { includeDefinition: context.includeDeclaration === true })
            .map(({ location }) => createVSCodeLocation(this.vscode, document, location)));
    }

    createDocumentSymbol(document, symbol) {
        const item = new this.vscode.DocumentSymbol(
            symbol.name,
            symbol.detail,
            symbol.symbol?.method != null ? this.vscode.SymbolKind.Method : getVSCodeSymbolKind(this.vscode, symbol.kind),
            createVSCodeRange(this.vscode, document, symbol.location),
            createVSCodeRange(this.vscode, document, symbol.selectionLocation)
        );

        item.children = symbol.children.map(child => this.createDocumentSymbol(document, child));

        return item;
    }

    #navigate(document, fallback, provide) {
        return this.respond(document, fallback, snapshot =>
            snapshot.semanticModel == null ? fallback : provide(getSemanticNavigationIndex(snapshot)));
    }
}

function getVSCodeSymbolKind({ SymbolKind }, kind) {
    switch (kind) {
        case SemanticSymbolKind.FUNCTION:
            return SymbolKind.Function;
        case SemanticSymbolKind.PARAMETER:
            return SymbolKind.TypeParameter;
        case SemanticSymbolKind.STRUCTURE:
            return SymbolKind.Struct;
        case STRUCTURE_FIELD_KIND:
            return SymbolKind.Field;
        default:
            return SymbolKind.Variable;
    }
}
