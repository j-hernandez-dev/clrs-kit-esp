import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { receivedParameters } from "../ast/declarations/Receivers.js";
import { walkAST } from "../ast/visitors/walkAST.js";
import { LibraryModule, MemoryFunctionName as M, StandardFunctionName as S } from "../standard-library/LibraryNames.js";
import { CallTargets } from "./CallTargets.js";

/** Las posiciones de todos los bloques de punteros: no se distingue de cuál es cada una. */
const POSITIONS = Symbol("posiciones");

/**
 * Qué puede tener la propiedad de un bloque de memoria: variables, parámetros, campos, posiciones y lo que devuelve cada función. Un
 * préstamo no libera nada, y no cuenta.
 *
 * Reúne todo lo que llega a cada sitio, sin seguir el orden en que ocurre: lo que no está
 * aquí nunca es dueño de nada. Por eso un programa que sólo usa memoria manual no cambia, y
 * uno que usa propiedad sólo vigila lo necesario. Necesita el programa completo.
 */
export class OwnerFlow {
    /** Símbolos, nombres de campos, `POSITIONS` y, por su declaración, las funciones que devuelven un bloque. */
    #owners = new Set();
    /** @type {CallTargets|null} Ninguno si nada puede ser dueño. */
    #targets = null;

    /**
     * @param {any} ast
     * @param {import("./SemanticModel.js").SemanticModel} model
     */
    constructor(ast, model) {
        this.model = model;

        if (model.usesLibraryName(M.RESERVE_OWNED) || model.usesLibraryName(M.RESERVE_SHARED)) {
            this.#targets = new CallTargets(ast, model);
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
                return this.#owners.has(POSITIONS) && this.#mayBeMemory(node);
            case N.DEREFERENCE:
                return this.#owners.has(POSITIONS);
            case N.FIELD_ACCESS:
                return this.#owners.has(node.indexes.length > 0 ? POSITIONS : node.field.name);
            case N.FUNCTION_CALL:
            case N.METHOD_CALL:
                return this.#givesOwner(node);
            default:
                return false;
        }
    }

    /** Si la variable o el parámetro que nombra un identificador puede ser dueño. */
    isOwner(identifier) {
        return this.#owners.has(this.#symbolOf(identifier));
    }

    /** Los campos que pueden tener la propiedad de otro bloque. */
    get owningFields() {
        return new Set([...this.#owners].filter(item => typeof item === "string"));
    }

    /** Si puede tenerla una posición de un bloque de punteros. */
    get hasOwningPositions() {
        return this.#owners.has(POSITIONS);
    }

    /** Si una función del programa puede devolver un bloque con propiedad. */
    returnsOwner(declaration) {
        return this.#owners.has(declaration);
    }

    /** Las funciones del programa a las que puede llamar; ver `CallTargets`. Sin dueños no hace falta saberlo. */
    #calledBy(call) {
        return this.#targets === null ? [] : this.#targets.of(call);
    }

    #symbolOf(node) {
        return this.model.getSymbol(node);
    }

    /** `nombre[índice]` no es de un arreglo normal, que no puede ser dueño. */
    #mayBeMemory({ identifier, indexes }) {
        const types = this.model.valueTypes;

        return indexes.length > 1 || types == null || types.mayBePointer(types.typeOf(identifier), true);
    }

    #givesOwner(call) {
        const functions = this.#calledBy(call);

        if (functions !== null) { return functions.some(declaration => this.returnsOwner(declaration)); }
        // `Intentar(Crear, [1])` da lo que devuelve `Crear`. Las que recorren un arreglo no dan ningún dueño.
        if (call.identifier.name === S.TRY) { return this.#targets !== null && this.#targets.receivedBy(call).some(declaration => this.returnsOwner(declaration)); }
        if (this.#symbolOf(call.identifier).library !== LibraryModule.MEMORY) { return false; }

        switch (call.identifier.name) {
            // De un préstamo, con las dos últimas, también sale otro dueño.
            case M.RESERVE_OWNED:
            case M.RESERVE_SHARED:
            case M.SHARE:
            case M.CLONE:
                return true;
            case M.TRANSFER:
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

        walkAST(ast, (node, owner, parent) => {
            switch (node.type) {
                case N.ASSIGNMENT:
                    // Un `para` avanza con números o con punteros de la memoria manual.
                    if (parent?.type !== N.FOR_STATEMENT) { flows.push({ target: this.#targetOf(node.left), value: node.right }); }
                    break;
                case N.RETURN_STATEMENT:
                    flows.push({ target: owner, value: node.expression });
                    break;
                case N.FUNCTION_CALL:
                case N.METHOD_CALL:
                    calls.push(node);
            }
        });

        // A un método no se le entrega el bloque con el que se llama.
        for (const call of calls) {
            const isMethod = call.type === N.METHOD_CALL;

            for (const declaration of this.#calledBy(call) ?? []) {
                receivedParameters(declaration).slice(isMethod ? 1 : 0)
                    .forEach(({ identifier }, index) => flows.push({ target: this.#symbolOf(identifier), value: call.arguments[index] }));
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
