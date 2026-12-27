import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { walkAST } from "../ast/visitors/walkAST.js";
import { LibraryModule, MemoryFunctionName as M } from "../standard-library/LibraryNames.js";
import { isFromLibrary, namesLibrary } from "./LibraryTypeRules.js";
import { isOnlyFunction } from "./SynchronousFunctions.js";

/** Las posiciones de todos los bloques de punteros: no se distingue de cuál es cada una. */
const POSITIONS = Symbol("posiciones");

/**
 * Qué puede tener la propiedad de un bloque de memoria: variables, parámetros, campos,
 * posiciones y lo que devuelve cada función.
 *
 * Reúne todo lo que llega a cada sitio, sin seguir el orden en que ocurre: lo que no está
 * aquí nunca es dueño de nada. Por eso un programa que sólo usa memoria manual no cambia, y
 * uno que usa propiedad sólo vigila lo necesario. Necesita el programa completo.
 */
export class OwnerFlow {
    /** Símbolos, nombres de campos, `POSITIONS` y, por su declaración, las funciones que devuelven un bloque. */
    #owners = new Set();
    /** Las variables que alguna vez se transfieren. */
    #transferred = new Set();
    /** La declaración de cada función, por su símbolo. */
    #functions = new Map();
    /** Las que se guardan en una variable o se pasan a otra: no se sabe quién las llama. */
    #detached = new Set();
    /** `Direccion(nodo.campo)`: una posición puede ser también un campo. */
    #pointsToFields = false;

    /**
     * @param {any} ast
     * @param {import("./SemanticModel.js").SemanticModel} model
     */
    constructor(ast, model) {
        this.model = model;

        if (model.usedFunctions(LibraryModule.MEMORY).has(M.RESERVE_OWNED)) {
            this.#solve(this.#collect(ast));
        }
    }

    /** Si una expresión puede dar un bloque con propiedad. */
    mayOwn(node) {
        switch (node?.type) {
            case N.GROUP_EXPRESSION:
                return this.mayOwn(node.expression);
            case N.LOGICAL_EXPRESSION:
                // `y` y `o` devuelven uno de sus operandos.
                return this.mayOwn(node.left) || this.mayOwn(node.right);
            case N.IDENTIFIER:
                return this.isOwner(node);
            case N.ACCESS:
                return this.#ownsPositions() && this.#mayBeMemory(node);
            case N.DEREFERENCE:
                return this.#ownsPositions();
            case N.FIELD_ACCESS:
                return node.indexes.length > 0 ? this.#ownsPositions() : this.#ownsField(node.field.name);
            case N.FUNCTION_CALL:
                return this.#givesOwner(node);
            default:
                return false;
        }
    }

    /** Si la variable o el parámetro que nombra un identificador puede ser dueño. */
    isOwner(identifier) {
        return this.#owners.has(this.#symbolOf(identifier));
    }

    /** Si además puede haber perdido su bloque con `Transferir`. */
    isTransferred(identifier) {
        return this.isOwner(identifier) && this.#transferred.has(this.#symbolOf(identifier));
    }

    /** Si una función del programa puede devolver un bloque con propiedad. */
    returnsOwner(declaration) {
        return this.#owners.has(declaration);
    }

    /** Si un argumento llega a un parámetro. Una función de biblioteca sólo lo usa. */
    isReceived(call, index) {
        const functions = this.#calledBy(call);

        return functions === null ? false : functions.length === 0 || functions.some(({ parameters }) => index < parameters.length);
    }

    #symbolOf(node) {
        return this.model.getSymbol(node);
    }

    #ownsField(name) {
        return this.#owners.has(name) || (this.#pointsToFields && this.#owners.has(POSITIONS));
    }

    #ownsPositions() {
        return this.#owners.has(POSITIONS) ||
            (this.#pointsToFields && [...this.#owners].some(owner => typeof owner === "string"));
    }

    /** `nombre[índice]` no es de un arreglo normal, que no puede ser dueño. */
    #mayBeMemory({ identifier, indexes }) {
        const types = this.model.valueTypes;

        return indexes.length > 1 || types == null || types.mayBePointer(types.typeOf(identifier), true);
    }

    /**
     * Las funciones del programa a las que puede llamar: una, o todas las que se guardan en
     * alguna variable. Si es de una biblioteca, null.
     */
    #calledBy({ identifier }) {
        const symbol = this.#symbolOf(identifier);

        if (isFromLibrary(symbol)) { return null; }

        const declaration = this.#functions.get(symbol);

        return declaration !== undefined && isOnlyFunction(symbol)
            ? [declaration]
            : [...this.#detached, declaration].filter(item => item !== undefined);
    }

    #givesOwner(call) {
        const functions = this.#calledBy(call);

        if (functions !== null) { return functions.some(declaration => this.returnsOwner(declaration)); }
        if (this.#symbolOf(call.identifier).library !== LibraryModule.MEMORY) { return false; }

        switch (call.identifier.name) {
            case M.RESERVE_OWNED:
                return true;
            case M.TRANSFER:
            case M.CLONE:
            case M.RESIZE:
                return this.mayOwn(call.arguments[0]);
            default:
                return false;
        }
    }

    /** Todo lo que se guarda en algún sitio. */
    #collect(ast) {
        const flows = [];
        const calls = [];
        const values = new Set();
        const getSymbol = node => this.#symbolOf(node);

        walkAST(ast, (node, owner, parent) => {
            switch (node.type) {
                case N.FUNCTION_DECLARATION:
                    this.#functions.set(getSymbol(node.identifier), node);
                    break;
                case N.ASSIGNMENT:
                    // Un `para` avanza con números o con punteros de la memoria manual.
                    if (parent?.type !== N.FOR_STATEMENT) { flows.push({ target: this.#targetOf(node.left), value: node.right }); }
                    break;
                case N.RETURN_STATEMENT:
                    flows.push({ target: owner, value: node.expression });
                    break;
                case N.FUNCTION_CALL:
                    calls.push(node);
                    break;
                case N.IDENTIFIER:
                    if (parent?.identifier !== node) { values.add(getSymbol(node)); }
            }
        });

        for (const symbol of values) {
            if (this.#functions.has(symbol)) { this.#detached.add(this.#functions.get(symbol)); }
        }

        for (const call of calls) {
            const [first] = call.arguments;

            if (namesLibrary(call.identifier, getSymbol, M.TRANSFER) && first?.type === N.IDENTIFIER) {
                this.#transferred.add(getSymbol(first));
            } else if (namesLibrary(call.identifier, getSymbol, M.ADDRESS) && first?.type === N.FIELD_ACCESS) {
                this.#pointsToFields = true;
            }

            for (const { parameters } of this.#calledBy(call) ?? []) {
                parameters.forEach(({ identifier }, index) => flows.push({ target: getSymbol(identifier), value: call.arguments[index] }));
            }
        }

        return flows;
    }

    /** Lo que identifica a un destino. Un arreglo normal no puede ser dueño: null. */
    #targetOf(node) {
        switch (node.type) {
            case N.IDENTIFIER:
                return this.#symbolOf(node);
            case N.FIELD_ACCESS:
                return node.indexes.length > 0 ? POSITIONS : node.field.name;
            default:
                return node.type === N.ACCESS && !this.#mayBeMemory(node) ? null : POSITIONS;
        }
    }

    /** Repite hasta que nada más puede ser dueño: un paso puede depender de otro. */
    #solve(flows) {
        for (let pending = flows, size = -1; size !== this.#owners.size;) {
            size = this.#owners.size;
            pending = pending.filter(({ target, value }) => {
                const isOwner = target != null && this.mayOwn(value);

                if (isOwner) { this.#owners.add(target); }

                return !isOwner;
            });
        }
    }
}
