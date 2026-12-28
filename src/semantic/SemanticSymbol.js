export const SemanticSymbolKind = Object.freeze({
    VARIABLE: "variable",
    FUNCTION: "function",
    PARAMETER: "parameter",
    STRUCTURE: "structure",
    BUILTIN: "builtin",
    GLOBAL: "global"
});

/**
 * Representa un único binding de JavaScript. Las redeclaraciones con `var`
 * agregan orígenes al mismo símbolo en lugar de crear un símbolo nuevo.
 */
export class SemanticSymbol {

    constructor({
        name,
        kind,
        scope,
        node = null,
        library = null
    }) {
        this.name = name;
        this.kind = kind;
        this.scope = scope;
        // Biblioteca que hay que incluir para usar el nombre, o null.
        this.library = library;
        this.kinds = new Set();
        this.declarations = [];
        /** De un método, la declaración de su estructura y su nombre sin ella; de lo demás, null. */
        this.method = null;
        /** Si es `este`, que nadie declara. */
        this.isReceiver = false;

        this.addDeclaration(kind, node);
    }

    addDeclaration(kind, node = null) {
        this.kinds.add(kind);

        if (node != null) {
            this.declarations.push({
                kind,
                node
            });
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

/** Una estructura que se llama como otra cosa: es un error que ya se avisó, y no hay más que decir de sus usos. */
export function isAmbiguousStructure(symbol) {
    return isStructure(symbol) && symbol.kinds.size > 1;
}
