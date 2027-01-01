import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { walkAST } from "../ast/visitors/walkAST.js";
import { receivedArgument } from "../standard-library/ArrayFunctions.js";
import { isFromLibrary, isOnlyFunction } from "./SemanticSymbol.js";

/** A qué funciones del programa puede llevar cada llamada. */
export class CallTargets {
    /** La declaración de cada función, por su símbolo. */
    #functions = new Map();
    /** Las que se guardan en una variable o se pasan a otra: no se sabe quién las llama. */
    #detached = new Set();

    /**
     * @param {any} ast
     * @param {import("./SemanticModel.js").SemanticModel} model
     */
    constructor(ast, model) {
        this.model = model;

        const values = new Set();

        walkAST(ast, (node, _owner, parent) => {
            if (node.type === N.FUNCTION_DECLARATION) {
                this.#functions.set(model.getSymbol(node.identifier), node);
            } else if (node.type === N.IDENTIFIER && parent?.identifier !== node) {
                values.add(model.getSymbol(node));
            }
        });

        for (const symbol of values) {
            if (this.#functions.has(symbol)) { this.#detached.add(this.#functions.get(symbol)); }
        }
    }

    /** Todas las declaraciones del programa. */
    get declarations() { return [...this.#functions.values()]; }

    /** La función que nombra un identificador, o undefined. */
    named(identifier) {
        return this.#functions.get(this.model.getSymbol(identifier));
    }

    /**
     * Una función, todas las que se guardan en alguna variable o todos los métodos con ese
     * nombre, si reciben esos argumentos: con otra cantidad el programa se detiene. Si es de una
     * biblioteca, null.
     *
     * @param {any} call una llamada a una función o a un método
     */
    of({ type, identifier, method, arguments: values }) {
        const accepts = item => item !== undefined && item.parameters.length === values.length;

        if (type === N.METHOD_CALL) {
            return this.model.methodsNamed(method.name).map(symbol => this.#functions.get(symbol)).filter(accepts);
        }

        const symbol = this.model.getSymbol(identifier);

        if (isFromLibrary(symbol)) { return null; }

        const declaration = this.#functions.get(symbol);

        return declaration !== undefined && isOnlyFunction(symbol)
            ? [declaration]
            : [...this.#detached, declaration].filter(accepts);
    }

    /**
     * Las funciones del programa que puede recibir una llamada a una de la biblioteca que llama a otra, como `Mapear(A, Doble)` o
     * `Intentar(Doble, [1])`. Si no se dice cuál es, todas las que se guardan en alguna variable. De cualquier otra llamada, ninguna.
     *
     * @param {any} call
     */
    receivedBy({ type, identifier, arguments: given }) {
        const received = type === N.FUNCTION_CALL ? given[receivedArgument(identifier.name) ?? -1] : undefined;

        if (received === undefined || !isFromLibrary(this.model.getSymbol(identifier))) { return []; }

        const symbol = received.type === N.IDENTIFIER ? this.model.getSymbol(received) : undefined;
        const declaration = this.#functions.get(symbol);

        return declaration !== undefined && isOnlyFunction(symbol) ? [declaration] : [...this.#detached];
    }
}
