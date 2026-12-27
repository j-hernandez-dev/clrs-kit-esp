/**
 * La propiedad durante la ejecución: qué variables son dueñas de un bloque, cuándo se
 * libera y qué usos lo copiarían sin querer.
 *
 * Es autocontenida: ver `createMemoryTypes`.
 *
 * Lo que da una función no tiene dueño todavía: lo será quien lo guarde. El compilador
 * sabe qué expresiones pueden dar un bloque con propiedad y sólo en ésas usa lo que hay
 * aquí; ver `OwnershipInstrumentation`.
 *
 * @param {{
 *   names: Record<string, string>,
 *   values: ReturnType<typeof import("../../language/ValueRules.js").createValueRules>,
 *   memory: ReturnType<typeof import("./MemoryManager.js").createMemoryManager>
 * }} options
 */
export function createMemoryOwners({ names, values, memory }) {
    const { isOwner } = memory;

    /** Las variables de un bloque de código que pueden tener un bloque de memoria. */
    class OwnerScope {
        #values = new Map();
        /** Lo que dio una función y se usó sin guardarlo, como en `Crear().clave`. */
        #loose = [];

        /** Una variable cambia de valor: si tenía otro bloque, se libera. */
        set(name, value) {
            const previous = this.#values.get(name);

            if (isOwner(value)) { memory.hold(value); }
            this.#values.set(name, value);
            discard(previous);

            return value;
        }

        keep(value) {
            if (isOwner(value)) { this.#loose.push(value); }

            return value;
        }

        /** Terminó una instrucción, y nadie guardó lo que quedaba suelto. */
        settle(value) {
            this.#loose.splice(0).forEach(discard);

            return value;
        }

        /** Terminó el bloque de código, aunque sea con `retornar` o con un error. Primero, lo último que se guardó. */
        close() {
            this.settle();
            [...this.#values.values()].reverse().forEach(discard);
            this.#values.clear();
        }
    }

    /** Un valor que nadie guarda ya. Si es un dueño que dejó de serlo, no hace nada. */
    function discard(value) {
        if (isOwner(value)) { memory.drop(value); }

        return value;
    }

    /** Una variable que ya transfirió su bloque no se puede usar, tampoco para compararla. */
    function present(value, name) {
        if (isOwner(value) && memory.isMoved(value)) { memory.requireTarget(value, name); }

        return value;
    }

    /**
     * Lo que se lee de un sitio para guardarlo en otro: `b = a`.
     *
     * @param {any} [target] la variable en cuya posición, o en cuyo campo, se guardaría. Si no
     * puede ser dueña de nada, transferir o clonar tampoco serviría
     */
    function unowned(value, name, target) {
        if (!isOwner(value)) { return value; }
        if (Array.isArray(target)) { return outsideArray(value); }
        if (memory.isManual(target)) { memory.rejectManualHolder(); }
        memory.requireTarget(value, name);

        return values.fail(`«${name}» tiene la propiedad de su bloque, y un bloque sólo tiene un dueño. ` +
            `«${names.TRANSFER}(${name})» pasa la propiedad y «${names.CLONE}(${name})» crea otro bloque igual.`);
    }

    /** Lo que se guarda en un arreglo normal. */
    function outsideArray(value) {
        return isOwner(value)
            ? values.fail("Un arreglo no puede ser dueño de un bloque, porque no tiene un final donde liberarlo. " +
                "Guárdalo en una variable, o en un campo o una posición de un bloque con propiedad.")
            : value;
    }

    return {
        /** Los del nivel principal del programa, que terminan con él. */
        globalOwners: new OwnerScope(),
        openOwners: () => new OwnerScope(),
        discard,
        present,
        unowned,
        outsideArray,
        /** Un puntero que avanza, como el de un `para`, es de la memoria manual. */
        unshared: (value, name) => isOwner(value) ? memory.rejectLoosePointer(name) : value,
        /** `Transferir(variable)` */
        transfer: memory.transfer,
        /** `retornar variable`: pasa a quien llamó lo que tenga, sea o no un bloque con propiedad. */
        handOver: (value, name, place) => isOwner(value) ? memory.transfer(value, name, place) : value
    };
}
