export const SemanticSymbolKind = Object.freeze({
    VARIABLE: "variable",
    FUNCTION: "function",
    PARAMETER: "parameter",
    STRUCTURE: "structure",
    BUILTIN: "builtin"
});

/** Lo que nombra un nombre. Asignarlo varias veces, o llamar igual a dos cosas, añade declaraciones al mismo símbolo. */
export class SemanticSymbol {

    constructor({ name, kind, scope, node = null, library = null }) {
        this.name = name;
        this.scope = scope;
        /** Biblioteca que hay que incluir para usar el nombre, o null. */
        this.library = library;
        this.kind = kind;
        this.kinds = new Set();
        this.declarations = [];
        /** Si es `este`, que nadie declara. */
        this.isReceiver = false;

        this.addDeclaration(kind, node);
    }

    addDeclaration(kind, node = null) {
        this.kinds.add(kind);

        if (node != null) {
            this.declarations.push({ kind, node });
        }

        return this;
    }

    hasKind(kind) {
        return this.kinds.has(kind);
    }
}

export function isStructure(symbol) {
    return symbol?.hasKind(SemanticSymbolKind.STRUCTURE) === true;
}

/** Un nombre que siempre es esa función: ninguna asignación lo cambia. */
export function isOnlyFunction(symbol) {
    return symbol?.hasKind(SemanticSymbolKind.FUNCTION) === true &&
        !symbol.hasKind(SemanticSymbolKind.VARIABLE) && !symbol.hasKind(SemanticSymbolKind.PARAMETER);
}

/** Un nombre de una biblioteca, y no uno del programa que se llama igual. */
export function isFromLibrary(symbol) {
    return symbol?.library != null && symbol.declarations.length === 0;
}

/** Si un identificador es esa función de una biblioteca, y no una del programa que se llama igual. */
export function namesLibrary(identifier, getSymbol, name) {
    return identifier.name === name && isFromLibrary(getSymbol(identifier));
}
