/** A qué se refiere cada nombre de un programa y qué valores puede tener cada expresión. */
export class SemanticModel {
    #context;

    /**
     * @param {import("./SemanticContext.js").SemanticContext} context
     * @param {import("./ValueTypes.js").ValueTypes} valueTypes
     */
    constructor(context, valueTypes) {
        this.#context = context;
        this.valueTypes = valueTypes;
        this.globalScope = context.globalScope;
        /** La declaración de cada estructura, por su símbolo. */
        this.structures = context.structures;
        /** Programa enlazado del que proviene el modelo, o null. */
        this.linkage = context.linkage;
    }

    /** El símbolo de un nombre, o null si no se puede usar ahí. */
    getSymbol(node) {
        return this.#context.symbolByNode.get(node) ?? null;
    }

    /** Los métodos con un nombre, en todo el programa: a cuál se llama se sabe al ejecutar. */
    methodsNamed(name) {
        return this.#context.methodsNamed(name);
    }

    /** Si el programa usa una función o un tipo de una biblioteca. */
    usesLibraryName(name) {
        return this.#context.usedNames.has(name);
    }
}
