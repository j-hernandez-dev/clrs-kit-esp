import { isLibraryModule, LIBRARY_NAMES, libraryModuleOf } from "../standard-library/LibraryNames.js";
import { SemanticScope, SemanticScopeType } from "./SemanticScope.js";
import { SemanticSymbol, SemanticSymbolKind } from "./SemanticSymbol.js";

/** Lo que se sabe de un programa mientras se relacionan sus nombres. */
export class SemanticContext {

    /**
     * @param {any} ast
     * @param {{ linkage?: any, libraries?: Iterable<string> }} options los de `createSemanticModel`
     */
    constructor(ast, { linkage = null, libraries = includedLibraries(ast) }) {
        this.linkage = linkage;
        this.libraries = new Set(libraries);
        this.environmentScope = createEnvironment();
        this.globalScope = new SemanticScope(SemanticScopeType.GLOBAL, this.environmentScope);
        this.currentScope = this.globalScope;
        this.symbolByNode = new WeakMap();
        /** Los nombres de las bibliotecas que usa el programa. */
        this.usedNames = new Set();
        /** La declaración de cada estructura, por su símbolo. */
        this.structures = new Map();
        /** Los métodos de cada estructura: su símbolo, por el de ella y por su nombre. */
        this.methods = new Map();
    }

    /**
     * Bibliotecas cuyas funciones puede usar un archivo: las que incluye y, en un programa enlazado, también las que incluyen
     * sus dependencias.
     */
    librariesFrom(sourceId = null) {
        return this.linkage == null ? this.libraries : this.linkage.librariesFrom(sourceId ?? this.linkage.rootId);
    }

    /** Los métodos con un nombre, en todo el programa: a cuál se llama se sabe al ejecutar. */
    methodsNamed(name) {
        return [...this.methods.values()].flatMap(methods => methods.get(name) ?? []);
    }

    /** Los de las estructuras que puede usar un archivo: las suyas y las de lo que incluye. */
    methodsFrom(sourceId, name) {
        const visible = this.linkage?.visibleFrom(sourceId ?? this.linkage.rootId);

        return [...this.structures]
            .filter(([, { location }]) => visible === undefined || visible.has(location?.sourceId))
            .flatMap(([structure]) => this.methods.get(structure)?.get(name) ?? []);
    }

    bind(node, symbol) {
        this.symbolByNode.set(node, symbol);

        if (symbol.library != null) {
            this.usedNames.add(symbol.name);
        }
    }

    define(name, kind, node) {
        return this.currentScope.define(name, kind, node);
    }

    createFunctionScope() {
        return new SemanticScope(SemanticScopeType.FUNCTION, this.currentScope);
    }

    createBlockScope() {
        return new SemanticScope(SemanticScopeType.BLOCK, this.currentScope);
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
}

function createEnvironment() {
    const scope = new SemanticScope(SemanticScopeType.ENVIRONMENT);

    for (const name of LIBRARY_NAMES) {
        scope.symbols.set(name, new SemanticSymbol({
            name, kind: SemanticSymbolKind.BUILTIN, scope, library: libraryModuleOf(name)
        }));
    }

    return scope;
}

function includedLibraries(ast) {
    return (ast.includes ?? []).map(include => include.path.value).filter(isLibraryModule);
}
