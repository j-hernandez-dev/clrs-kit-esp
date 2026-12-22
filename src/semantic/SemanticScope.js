import {
    SemanticSymbol
} from "./SemanticSymbol.js";

export const SemanticScopeType = Object.freeze({
    ENVIRONMENT: "environment",
    GLOBAL: "global",
    FUNCTION: "function",
    BLOCK: "block"
});

/**
 * Ámbito léxico de nombres. El programa y cada función abren un ámbito
 * propio; los cuerpos de `si`, `sino si`, `sino`, `mientras` y `para`, y el
 * propio ciclo `para` para su variable de control, abren ámbitos de bloque.
 *
 * El ámbito del entorno contiene al del programa y reúne lo que CLRS ya trae:
 * las funciones de sus bibliotecas y los nombres de JavaScript. Declarar uno
 * de esos nombres crea un símbolo propio que lo oculta, sin modificarlo.
 */
export class SemanticScope {

    constructor({
        type,
        parent = null,
        node = null,
        name = null
    }) {
        this.type = type;
        this.parent = parent;
        this.node = node;
        this.name = name;
        this.symbols = new Map();
        this.children = [];

        if (parent != null) {
            parent.children.push(this);
        }
    }

    define(name, kind, node = null) {
        const existing =
            this.symbols.get(name);

        if (existing != null) {
            return existing.addDeclaration(
                kind,
                node
            );
        }

        const symbol = new SemanticSymbol({
            name,
            kind,
            scope: this,
            node
        });

        this.symbols.set(name, symbol);

        return symbol;
    }

    resolveOwn(name) {
        return this.symbols.get(name) ?? null;
    }

    resolve(name) {
        return (
            this.resolveOwn(name) ??
            this.parent?.resolve(name) ??
            null
        );
    }

    /**
     * Ámbito que delimita las variables propias: la función que contiene a
     * este ámbito o, fuera de toda función, el ámbito global del programa.
     */
    get boundary() {
        return this.type === SemanticScopeType.BLOCK
            ? this.parent?.boundary ?? this
            : this;
    }

    /** Ámbitos desde este hasta su frontera, incluida. */
    get chainToBoundary() {
        const chain = [];
        let scope = this;

        while (scope != null) {
            chain.push(scope);

            if (scope.type !== SemanticScopeType.BLOCK) {
                break;
            }

            scope = scope.parent;
        }

        return chain;
    }

    get enclosingFunction() {
        if (
            this.type ===
            SemanticScopeType.FUNCTION
        ) {
            return this;
        }

        return (
            this.parent?.enclosingFunction ??
            null
        );
    }
}
