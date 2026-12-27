import { LibraryModule } from "../standard-library/LibraryNames.js";

/**
 * Resultado consultable del análisis semántico.
 */
export class SemanticModel {

    constructor(context) {
        this.globalScope =
            context.globalScope;
        this.scopes =
            Object.freeze([
                ...context.scopes
            ]);
        this.references =
            Object.freeze([
                ...context.references
            ]);
        this.scopeByNode =
            context.scopeByNode;
        this.functionScopeByNode =
            context.functionScopeByNode;
        this.symbolByNode =
            context.symbolByNode;
        /** La declaración de cada estructura, por su símbolo. */
        this.structures = context.structures;
        this.gui = context.gui;
        /** Qué clases de valor puede tener cada expresión: ver `ValueTypes`. */
        this.valueTypes = context.valueTypes;
        // Programa enlazado del que proviene el modelo, o null.
        this.linkage = context.linkage ?? null;
        this.libraries = context.libraries;
    }

    /** Bibliotecas cuyas funciones puede usar un archivo del programa. */
    librariesFrom(sourceId = null) {
        return this.linkage == null
            ? this.libraries
            : this.linkage.librariesFrom(sourceId ?? this.linkage.rootId);
    }

    /** Los nombres de una biblioteca que usa el programa: funciones y, en la de memoria, tipos. */
    usedFunctions(library) {
        return new Set(
            this.references
                .filter(({ symbol }) => symbol.library === library)
                .map(({ symbol }) => symbol.name)
        );
    }

    /** Si el programa necesita la memoria al ejecutar: usa algo de su biblioteca, `*` o un campo. */
    get usesMemory() {
        return (this.valueTypes?.dereferences.length ?? 0) + (this.valueTypes?.fieldAccesses.length ?? 0) > 0 ||
            this.references.some(({ symbol }) => symbol.library === LibraryModule.MEMORY);
    }

    getScope(node) {
        return (
            this.scopeByNode.get(node) ??
            null
        );
    }

    getFunctionScope(node) {
        return (
            this.functionScopeByNode
                .get(node) ??
            null
        );
    }

    getSymbol(node) {
        return (
            this.symbolByNode.get(node) ??
            null
        );
    }

    resolve(name, scope = this.globalScope) {
        return scope.resolve(name);
    }
}
