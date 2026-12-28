import { NodeTypes as N } from "../ast/core/NodeTypes.js";
import { unwrapGroup } from "../ast/expressions/GroupExpressionNode.js";
import { receivedParameters } from "../ast/declarations/MethodHeaderNode.js";
import { walkAST } from "../ast/visitors/walkAST.js";
import { LibraryModule, MemoryFunctionName as M } from "../standard-library/LibraryNames.js";
import { CallTargets } from "./CallTargets.js";
import { namesLibrary } from "./LibraryTypeRules.js";

const CALLS = new Set([N.FUNCTION_CALL, N.METHOD_CALL]);
/** Las posiciones de todos los bloques de punteros: no se distingue de cuál es cada una. */
const POSITIONS = Symbol("posiciones");

/**
 * Qué puede tener la propiedad de un bloque de memoria, o un préstamo de él: variables, parámetros, campos,
 * posiciones y lo que devuelve cada función.
 *
 * Reúne todo lo que llega a cada sitio, sin seguir el orden en que ocurre: lo que no está
 * aquí nunca es dueño de nada. Por eso un programa que sólo usa memoria manual no cambia, y
 * uno que usa propiedad sólo vigila lo necesario. Necesita el programa completo.
 */
export class OwnerFlow {
    /** Símbolos, nombres de campos, `POSITIONS` y, por su declaración, las funciones que devuelven un bloque. */
    #owners = new Set();
    /** Una referencia débil no es dueña, pero de ella puede salir otro dueño o un préstamo. */
    #hasWeakReferences = false;
    /** Las variables que alguna vez se transfieren, o cuyo préstamo se termina antes de tiempo. */
    #transferred = new Set();
    /** @type {CallTargets|null} Ninguno si nada puede ser dueño. */
    #targets = null;
    #countsLoans;

    /**
     * @param {any} ast
     * @param {import("./SemanticModel.js").SemanticModel} model
     * @param {{ countsLoans?: boolean }} [options]
     * `countsLoans`: si también cuenta quien sólo tiene un préstamo, que no libera nada.
     */
    constructor(ast, model, { countsLoans = true } = {}) {
        this.model = model;
        this.#countsLoans = countsLoans;

        const used = model.usedFunctions(LibraryModule.MEMORY);

        this.#hasWeakReferences = used.has(M.WEAKEN);
        if (used.has(M.RESERVE_OWNED) || used.has(M.RESERVE_SHARED)) {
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

    /** Si además puede haber dejado de servir, con `Transferir` o con `FinalizarPrestamo`. */
    isTransferred(identifier) {
        return this.isOwner(identifier) && this.#transferred.has(this.#symbolOf(identifier));
    }

    /** Los campos que pueden tener la propiedad de otro bloque. */
    get owningFields() {
        return new Set([...this.#owners].filter(item => typeof item === "string"));
    }

    /** Si puede tenerla una posición de un bloque de punteros. */
    get hasOwningPositions() {
        return this.#owners.has(POSITIONS);
    }

    /** Si una función tiene algo que terminar: usa un dueño o llama a quien puede dar uno. */
    usesOwners(declaration) {
        let found = false;

        walkAST(declaration, node => {
            found ||= (node.type === N.IDENTIFIER && this.isOwner(node)) || (CALLS.has(node.type) && this.mayOwn(node));
        });

        return found;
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
        if (this.#symbolOf(call.identifier).library !== LibraryModule.MEMORY) { return false; }

        switch (call.identifier.name) {
            case M.RESERVE_OWNED:
            case M.RESERVE_SHARED:
                return true;
            case M.LEND:
            case M.LEND_MUTABLE:
                return this.#countsLoans && (this.#hasWeakReferences || this.mayOwn(call.arguments[0]));
            case M.SHARE:
            case M.CLONE:
                // De un préstamo también sale otro dueño.
                return this.#hasWeakReferences || !this.#countsLoans || this.mayOwn(call.arguments[0]);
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
        const getSymbol = node => this.#symbolOf(node);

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

        for (const call of calls) {
            const isMethod = call.type === N.METHOD_CALL;
            const [first] = call.arguments;

            if (!isMethod && [M.TRANSFER, M.END_LOAN].some(name => namesLibrary(call.identifier, getSymbol, name)) && first?.type === N.IDENTIFIER) {
                this.#transferred.add(getSymbol(first));
            }

            const values = isMethod ? [pointerTo(call.object), ...call.arguments] : call.arguments;

            for (const declaration of this.#calledBy(call) ?? []) {
                receivedParameters(declaration).forEach(({ identifier }, index) => {
                    const isReceiver = isMethod && index === 0;

                    // A un método no se le entrega el bloque.
                    if (!isReceiver || this.#countsLoans) { flows.push({ target: getSymbol(identifier), value: values[index], isReceiver }); }
                });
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
            pending = pending.filter(({ target, value, isReceiver = false }) => {
                // Con una referencia débil también se llama a un método, y mientras dura no se libera su bloque.
                const isOwner = target != null && ((isReceiver && this.#hasWeakReferences) || this.mayOwn(value));

                if (isOwner) { this.#owners.add(target); }

                return !isOwner;
            });
        }
    }
}

/** El puntero con el que se llega a la estructura de un método: en `nodos[2].F()`, `nodos`. */
function pointerTo(object) {
    const node = unwrapGroup(object);

    switch (node.type) {
        case N.DEREFERENCE:
            return node.pointer;
        case N.ACCESS:
            return node.identifier;
        case N.FIELD_ACCESS:
            return { ...node, indexes: [] };
        default:
            return node;
    }
}
