import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { DEFAULT_GENERATION_CONTEXT } from "../GenerationContext.js";

/**
 * Emite lo que libera a tiempo los bloques con propiedad. `OwnerFlow` dice qué puede
 * tener uno; en lo demás no emite nada.
 *
 * Un bloque de código abre un `OwnerScope` si alguna de sus variables puede ser dueña, y
 * lo cierra en un `finally`: también termina con `retornar` o con un error. Las variables
 * del nivel principal terminan con el programa, y su ámbito ya existe.
 *
 * Cada ámbito tiene su nombre, porque un bloque interior puede cambiar una variable de
 * otro que lo contiene.
 */
export class OwnershipInstrumentation {
    /** Los bloques de código abiertos, de fuera hacia dentro. */
    #scopes;
    #count = 0;

    /**
     * @param {{
     *   programKey?: string,
     *   program?: any,
     *   flow?: import("../../semantic/OwnerFlow.js").OwnerFlow|null,
     *   getSymbol?: (node: any) => any
     * }} [options]
     * `flow`: null si el programa no usa la memoria.
     */
    constructor({ programKey = DEFAULT_GENERATION_CONTEXT.programKey, program = null, flow = null, getSymbol = () => null } = {}) {
        this.programKey = programKey;
        this.flow = flow;
        this.getSymbol = getSymbol;
        this.#scopes = [{ node: program, name: this.#helper("globalOwners"), hasLoose: false }];
    }

    mayOwn(node) {
        return this.flow?.mayOwn(node) === true;
    }

    isTransferred(identifier) {
        return this.flow?.isTransferred(identifier) === true;
    }

    isReceived(call, index) {
        return this.flow?.isReceived(call, index) === true;
    }

    usesOwners(declaration) {
        return this.flow?.usesOwners(declaration) === true;
    }

    returnsOwner(declaration) {
        return this.flow?.returnsOwner(declaration) === true;
    }

    /** `node`: el bloque del árbol o, si es el cuerpo de una función, su declaración. */
    open(node) {
        this.#scopes.push({ node, name: null, hasLoose: false });
    }

    /** @returns {string|null} el nombre que hay que declarar para sus dueños, o null si no hace falta */
    close() {
        return this.#scopes.pop().name;
    }

    /** Crea los dueños de un bloque de código. */
    declare(name) {
        return `const ${name} = ${this.#helper("openOwners")}();\n`;
    }

    /** El valor que recibe una variable. Si puede ser dueña, lo guarda su ámbito. */
    assign(identifier, value) {
        const scope = this.flow?.isOwner(identifier) === true
            ? this.#scopes.findLast(({ node }) => node === this.getSymbol(identifier).scope.node)
            : undefined;

        return scope === undefined ? value : `${this.#nameOf(scope)}.set(${JSON.stringify(identifier.name)}, ${value})`;
    }

    /** Lo que recibió un parámetro, si puede ser un bloque con propiedad. */
    receive(identifier, value) {
        const received = this.assign(identifier, value);

        return received === value ? "" : `${received};\n`;
    }

    /** Un bloque que da una llamada y no se guarda: ver `settle`. */
    keep(value) {
        const scope = this.#scopes.at(-1);

        scope.hasLoose = true;

        return `${this.#nameOf(scope)}.keep(${value})`;
    }

    /** Lo que emite una instrucción. Si dentro quedó algo sin guardar, lo libera al terminar. */
    settle(code) {
        const scope = this.#scopes.at(-1);

        if (!scope.hasLoose) { return code; }
        scope.hasLoose = false;

        return `${scope.name}.settle(${code})`;
    }

    /** Una llamada que es toda la instrucción. `mayOwn`: si lo que devuelve, y nadie guarda, hay que liberarlo. */
    discard(call, mayOwn) {
        return mayOwn ? `${this.#helper("discard")}(${call})` : call;
    }

    /** Si una variable es de la función que se está emitiendo, y por tanto termina al retornar. */
    isLocal(identifier) {
        const current = this.#scopes.findLast(({ node }) => node?.type === NodeTypes.FUNCTION_DECLARATION);

        return this.getSymbol(identifier)?.scope.enclosingFunction?.node === current?.node;
    }

    #nameOf(scope) {
        scope.name ??= `$clrs$owners${this.#count += 1}`;

        return scope.name;
    }

    #helper(name) {
        return `${name}_${this.programKey}`;
    }
}
