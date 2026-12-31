import { SemanticSymbol } from "./SemanticSymbol.js";

export const SemanticScopeType = Object.freeze({
    ENVIRONMENT: "environment",
    GLOBAL: "global",
    FUNCTION: "function",
    BLOCK: "block"
});

/**
 * Ámbito léxico de nombres. El programa y cada función abren un ámbito propio; los cuerpos de `si`, `sino si`, `sino`, `mientras` y
 * `para`, y el propio ciclo `para` para su variable de control, abren ámbitos de bloque.
 *
 * El del entorno contiene al del programa y reúne las funciones de las bibliotecas. Declarar uno de esos nombres crea un símbolo
 * propio que lo oculta, sin modificarlo.
 */
export class SemanticScope {

    /**
     * @param {string} type
     * @param {SemanticScope|null} [parent]
     */
    constructor(type, parent = null) {
        this.type = type;
        this.parent = parent;
        /** @type {Map<string, SemanticSymbol>} */
        this.symbols = new Map();
    }

    define(name, kind, node) {
        const existing = this.symbols.get(name);

        if (existing != null) {
            return existing.addDeclaration(kind, node);
        }

        const symbol = new SemanticSymbol({ name, kind, scope: this, node });

        this.symbols.set(name, symbol);

        return symbol;
    }

    resolveOwn(name) {
        return this.symbols.get(name) ?? null;
    }

    /** Ámbitos desde este hasta la función que lo contiene o, fuera de toda función, hasta el del programa. */
    get chainToBoundary() {
        const chain = [this];

        while (chain.at(-1).type === SemanticScopeType.BLOCK) {
            chain.push(chain.at(-1).parent);
        }

        return chain;
    }
}
