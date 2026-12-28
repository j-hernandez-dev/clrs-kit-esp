import {
    SemanticScope,
    SemanticScopeType
} from "./SemanticScope.js";
import {
    SemanticSymbol,
    SemanticSymbolKind
} from "./SemanticSymbol.js";
import {
    isLibraryModule,
    libraryModuleOf
} from "../standard-library/LibraryNames.js";

/**
 * Estado compartido del análisis semántico.
 */
export class SemanticContext {

    /**
     * @param {any} ast
     * @param {string[]} [globalNames]
     * @param {{ linkage?: object|null, libraries?: Iterable<string> }} [options]
     * `linkage` es el programa enlazado cuando el AST reúne varios archivos.
     * `libraries` reemplaza a las bibliotecas que incluye la cabecera.
     */
    constructor(ast, globalNames = [], options = {}) {
        this.linkage = options.linkage ?? null;
        this.libraries = new Set(
            options.libraries ??
            includedLibraries(ast)
        );
        this.environmentScope = createEnvironment(globalNames);
        this.globalScope = new SemanticScope({
            type: SemanticScopeType.GLOBAL,
            parent: this.environmentScope,
            node: ast,
            name: "<programa>"
        });
        this.currentScope = this.globalScope;
        this.scopes = [this.globalScope];
        this.scopeByNode = new WeakMap();
        this.functionScopeByNode =
            new WeakMap();
        this.symbolByNode = new WeakMap();
        /** La declaración de cada estructura, por su símbolo. */
        this.structures = new Map();
        /** Los métodos de cada estructura: su símbolo, por el de ella y por su nombre. */
        this.methods = new Map();
        this.references = [];
        this.errors = [];

        this.recordScope(ast);
    }

    /**
     * Bibliotecas cuyas funciones puede usar un archivo: las que incluye y,
     * en un programa enlazado, también las que incluyen sus dependencias.
     */
    librariesFrom(sourceId = null) {
        return this.linkage == null
            ? this.libraries
            : this.linkage.librariesFrom(sourceId ?? this.linkage.rootId);
    }

    /**
     * Las estructuras que puede usar un archivo: las suyas y las de lo que incluye.
     *
     * @returns {Map<any, any>} la declaración de cada una, por su símbolo
     */
    structuresFrom(sourceId = null) {
        if (this.linkage == null) {
            return this.structures;
        }

        const visible = this.linkage.visibleFrom(sourceId ?? this.linkage.rootId);

        return new Map([...this.structures].filter(([, { location }]) => visible.has(location?.sourceId)));
    }

    /** Los métodos con un nombre, en todo el programa: a cuál se llama se sabe al ejecutar. */
    methodsNamed(name) {
        return [...this.methods.values()].flatMap(methods => methods.get(name) ?? []);
    }

    /**
     * Los métodos con un nombre de las estructuras que puede usar un archivo: su símbolo.
     *
     * @returns {any[]}
     */
    methodsFrom(sourceId, name) {
        return [...this.structuresFrom(sourceId).keys()].flatMap(structure => this.methods.get(structure)?.get(name) ?? []);
    }

    /**
     * Una estructura del programa con ese campo y el archivo donde está, la vea o no
     * quien pregunta. Sin varios archivos, null: se ven todas.
     */
    findStructureWith(field) {
        return this.#findStructure((_symbol, { fields }) => fields.some(item => item.field.name === field));
    }

    /** Lo mismo, con ese método. */
    findStructureWithMethod(name) {
        return this.#findStructure(symbol => this.methods.get(symbol)?.has(name) === true);
    }

    #findStructure(accepts) {
        const [symbol, { location }] = this.linkage == null ? [null, {}]
            : [...this.structures].find(([key, declaration]) => accepts(key, declaration)) ?? [null, {}];

        return symbol === null ? null : { name: symbol.name, file: this.linkage.sourceName(location.sourceId) };
    }

    /** Si un archivo puede llamar a una función del programa con ese nombre. */
    hasFunction(name, sourceId) {
        const symbol = this.globalScope.resolveOwn(name);
        const visible = this.linkage?.visibleFrom(sourceId ?? this.linkage.rootId);

        return symbol?.hasKind(SemanticSymbolKind.FUNCTION) === true &&
            (visible === undefined || symbol.declarations.some(({ node }) => visible.has(node.location?.sourceId)));
    }

    recordScope(node, scope = this.currentScope) {
        if (
            node != null &&
            typeof node === "object"
        ) {
            this.scopeByNode.set(node, scope);
        }

        return scope;
    }

    bind(node, symbol, reference = false) {
        if (
            node != null &&
            typeof node === "object"
        ) {
            this.symbolByNode.set(node, symbol);

            if (reference) {
                this.references.push({
                    node,
                    symbol,
                    scope: this.currentScope
                });
            }
        }

        return symbol;
    }

    define(name, kind, node = null) {
        return this.currentScope.define(
            name,
            kind,
            node
        );
    }

    createFunctionScope(node) {
        const existing =
            this.functionScopeByNode.get(node);

        if (existing != null) {
            return existing;
        }

        const scope = new SemanticScope({
            type: SemanticScopeType.FUNCTION,
            parent: this.currentScope,
            node,
            name:
                node?.identifier?.name ??
                "<función>"
        });

        this.scopes.push(scope);
        this.functionScopeByNode.set(
            node,
            scope
        );

        return scope;
    }

    createBlockScope(node) {
        const scope = new SemanticScope({
            type: SemanticScopeType.BLOCK,
            parent: this.currentScope,
            node
        });

        this.scopes.push(scope);

        return scope;
    }

    getFunctionScope(node) {
        return (
            this.functionScopeByNode.get(node) ??
            null
        );
    }

    withScope(scope, operation) {
        const previous = this.currentScope;

        this.currentScope = scope;

        try {
            return operation();
        } finally {
            this.currentScope = previous;
        }
    }

    report(error) {
        this.errors.push(error);

        return error;
    }
}

function createEnvironment(names) {
    const scope = new SemanticScope({
        type: SemanticScopeType.ENVIRONMENT,
        name: "<entorno>"
    });

    for (const name of names) {
        scope.symbols.set(
            name,
            new SemanticSymbol({
                name,
                kind: SemanticSymbolKind.BUILTIN,
                scope,
                library: libraryModuleOf(name)
            })
        );
    }

    return scope;
}

function includedLibraries(ast) {
    return (ast?.includes ?? [])
        .map(include => include.path?.value)
        .filter(isLibraryModule);
}
