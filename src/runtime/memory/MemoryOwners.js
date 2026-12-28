/**
 * La propiedad durante la ejecución: qué variables son dueñas de un bloque o lo tienen
 * prestado, cuándo se libera o termina el préstamo, y qué usos lo copiarían sin querer.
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
 *   memory: ReturnType<typeof import("./MemoryManager.js").createMemoryManager>,
 *   canRecover?: boolean
 * }} options
 * `canRecover`: el programa puede seguir después de un error. Ver `protect`.
 */
export function createMemoryOwners({ names, values, memory, canRecover = false }) {
    const { isOwner, isBorrowed } = memory;
    /** Los bloques de código que no han terminado. Sólo se apuntan si `canRecover`: cuesta tiempo en cada llamada. */
    const open = new Set();

    /** Las variables de un bloque de código que pueden tener un bloque de memoria o un préstamo. */
    class OwnerScope {
        /**
         * Sus variables, de la última que se guardó por primera vez a la primera. Se crea un ámbito en cada
         * vuelta de un bucle y suelen ser una o dos: por eso es una cadena, y no un `Map`.
         *
         * @type {Entry|null}
         */
        #variables = null;
        /** Lo que dio una función y se usó sin guardarlo, como en `Crear().clave`, por orden. */
        #loose = null;

        constructor() { if (canRecover) { open.add(this); } }

        /** Lo que guarda ahora. */
        get held() { return [...listValues(this.#variables).reverse(), ...listValues(this.#loose)].filter(value => !isFree(value)); }

        /** Una variable cambia de valor: si tenía otro bloque, se libera, y si era un préstamo, termina. */
        set(name, value) {
            let variable = this.#variables;

            while (variable !== null && variable.name !== name) { variable = variable.next; }

            const previous = variable === null ? null : variable.value;
            const loan = findLoan(previous);

            if (loan !== null) { rejectLent(`«${name}» recibe otro valor, y`, "su bloque", loan); }
            if (isOwner(value)) { memory.hold(value); }
            if (variable === null) { this.#variables = { name, value, next: this.#variables }; } else { variable.value = value; }
            end(previous);

            return value;
        }

        keep(value) {
            if (!isFree(value)) {
                const entry = { name: null, value, next: null };
                let last = this.#loose;

                while (last !== null && last.next !== null) { last = last.next; }
                if (last === null) { this.#loose = entry; } else { last.next = entry; }
            }

            return value;
        }

        /** Terminó una instrucción, y nadie guardó lo que quedaba suelto. */
        settle(value) {
            const loose = this.#loose;

            this.#loose = null;
            finish(loose);

            return value;
        }

        /** Terminó el bloque de código, también con `retornar`. Primero, lo último que se guardó. */
        close() {
            const variables = this.#variables;

            if (canRecover) { open.delete(this); }
            this.#variables = null;
            this.settle();
            finish(variables);
        }

        /** Lo mismo cuando termina por un error: ése es el que se explica. */
        abandon(error) {
            const values = [...listValues(this.#loose), ...listValues(this.#variables)];

            this.#loose = null;
            this.#variables = null;
            values.forEach(end);

            return error;
        }
    }

    /**
     * @typedef {{ name: string|null, value: any, next: Entry|null }} Entry
     * Lo que guarda una variable, o un valor suelto si `name` es null.
     */

    function listValues(first) {
        const items = [];

        for (let entry = first; entry !== null; entry = entry.next) { items.push(entry.value); }

        return items;
    }

    /** Termina varios valores a la vez. Un préstamo no impide que termine su dueño si lo hacen juntos. */
    function finish(first) {
        for (let entry = first; entry !== null; entry = entry.next) { if (isBorrowed(entry.value)) { end(entry.value); } }

        let problem = null;

        for (let entry = first; entry !== null; entry = entry.next) {
            const { name, value } = entry;
            const loan = findLoan(value);

            if (loan !== null) {
                problem ??= name === null
                    ? ["Este bloque termina con la instrucción, porque nadie lo guarda, y", "", loan]
                    : [`«${name}» termina aquí, y`, "su bloque", loan];
            }
            end(value);
        }

        // Después de liberarlo todo: el programa no sigue.
        if (problem !== null) { rejectLent(...problem); }
    }

    /** Qué sigue prestado de lo que tiene un dueño, o null. */
    const findLoan = value => isOwner(value) ? memory.describeLoan(value) : null;

    /**
     * @param {string} event qué le pasa al dueño
     * @param {string} subject cómo se llama a su bloque
     */
    function rejectLent(event, subject, { place, isPart, isMethod }) {
        const start = [event, isPart ? "algo que posee" : subject].filter(Boolean).join(" ");

        values.fail(isMethod
            ? `${start} tiene en marcha el método que se llamó en ${place}. Un método no puede durar más que el dueño.`
            : `${start} sigue prestado desde ${place}. Un préstamo no puede durar más que el dueño.`);
    }

    /** Un valor que nadie guarda ya. Si dejó de ser dueño, o el préstamo ya terminó, no hace nada. */
    function end(value) {
        if (isOwner(value)) { memory.drop(value); } else if (isBorrowed(value)) { memory.endLoan(value); }
    }

    /** Lo que devuelve una llamada que es toda la instrucción. */
    function discard(value) {
        if (!isFree(value)) { finish({ name: null, value, next: null }); }

        return value;
    }

    /** Una variable que ya transfirió su bloque, o terminó su préstamo, no se puede usar, tampoco para compararla. */
    function present(value, name) {
        if ((isOwner(value) && memory.isMoved(value)) || isBorrowed(value)) { memory.requireTarget(value, name); }

        return value;
    }

    /** Un valor que no es dueño ni un préstamo se copia sin más. */
    const isFree = value => !isOwner(value) && !isBorrowed(value);

    /**
     * Lo que se lee de un sitio para guardarlo en otro: `b = a`.
     *
     * @param {any} [target] la variable en cuya posición, o en cuyo campo, se guardaría, o null si
     * no es de una sola. Si no puede ser dueña de nada, transferir o clonar tampoco serviría. Sin
     * él, se guarda en una variable
     */
    function unowned(value, name, target) {
        if (isFree(value)) { return value; }
        if (Array.isArray(target)) { return outsideArray(value); }
        if (memory.isManual(target)) { memory.rejectManualHolder(); }
        memory.requireTarget(value, name);
        if (!isBorrowed(value) && memory.isShared(value)) {
            return values.fail(`«${name}» es dueño de un bloque compartido, y así no se copia. «${names.SHARE}(${name})» añade otro dueño` +
                `${target === undefined ? `, «${names.LEND}(${name})» deja usarlo` : ""} y «${names.TRANSFER}(${name})» pasa el suyo.`);
        }
        if (!isLoan(value)) {
            return values.fail(`«${name}» tiene la propiedad de su bloque, y un bloque sólo tiene un dueño. ` +
                `«${names.TRANSFER}(${name})» pasa la propiedad${target === undefined ? `, «${names.LEND}(${name})» deja usarlo` : ""} ` +
                `y «${names.CLONE}(${name})» crea otro bloque igual.`);
        }
        if (value.loan.isMethod) { return rejectReceiver(value, name, target); }
        if (target !== undefined) { return memory.rejectStoredLoan(); }

        return value.loan.isMutable
            ? values.fail(`«${name}» es un préstamo de escritura, y sólo puede haber uno. «${names.LEND_MUTABLE}(${name})» lo presta a su vez, ` +
                `y mientras tanto «${name}» espera.`)
            : memory.lend(value, false, value.loan.place);
    }

    /** `este` termina con su método: en su lugar se guarda otra cosa. */
    function rejectReceiver(value, name, target) {
        const ways = [
            ...(memory.isShared(value) ? [`«${names.SHARE}(${name})» añade otro dueño`, `«${names.WEAKEN}(${name})» apunta a él sin serlo`] : []),
            ...(target === undefined ? [`«${names.LEND}(${name})» y «${names.LEND_MUTABLE}(${name})» lo prestan`] : []),
            `«${names.CLONE}(${name})» crea otro bloque igual`
        ];

        return values.fail(`«${name}» sólo se usa mientras dura el método, y así no se copia: ` +
            `${ways.length === 1 ? ways[0] : `${ways.slice(0, -1).join(", ")} y ${ways.at(-1)}`}.`);
    }

    /** Si es el préstamo que guarda una variable, y no algo que se alcanza con él, como `p.siguiente`. */
    const isLoan = value => value.loan?.pointer === value;

    /** Un argumento de una función del programa. Un préstamo se presta a su vez, y termina con la función. */
    function passed(value, name) {
        if (!isBorrowed(value) || !isLoan(value)) { return unowned(value, name); }

        const { loan } = present(value, name);

        return loan.isMethod ? memory.receive(value, name, loan.place) : memory.lend(value, loan.isMutable, loan.place);
    }

    /** Lo que se guarda en un arreglo normal. */
    function outsideArray(value) {
        return isFree(value) ? value
            : isBorrowed(value) ? memory.rejectStoredLoan()
                : values.fail("Un arreglo no puede ser dueño de un bloque, porque no tiene un final donde liberarlo. " +
                    "Guárdalo en una variable, o en un campo o una posición de un bloque con propiedad.");
    }

    /** Lo que nadie guarda en este momento: ver `findLoose`. */
    const findLoose = () => memory.findLoose([...open].flatMap(scope => scope.held));

    return {
        /**
         * Antes de llamar a lo que puede fallar. En `F(Crear(), A[-1])` nadie llega a guardar lo que
         * da `Crear`: si el error se atrapa, lo que devuelve esta función lo libera. Lo que ya
         * estaba así es de quien llamó y se conserva, y también lo que guardan mientras tanto
         * las variables de otra respuesta de un programa gráfico.
         */
        protect() {
            const before = findLoose();

            return () => memory.endLoose(findLoose(), before);
        },
        /** Los del nivel principal del programa, que terminan con él. */
        globalOwners: new OwnerScope(),
        openOwners: () => new OwnerScope(),
        discard,
        present,
        unowned,
        passed,
        outsideArray,
        /** Un puntero que avanza, como el de un `para`, es de la memoria manual. */
        unshared: (value, name) => isFree(value) ? value : memory.rejectLoosePointer(value, name),
        /** `Transferir(variable)` */
        transfer: memory.transfer,
        /**
         * `retornar variable`: pasa a quien llamó lo que tenga. Los préstamos de su bloque son de
         * variables que terminan también ahí, así que no lo impiden.
         */
        handOver(value, name, place) {
            if (isFree(value)) { return value; }
            memory.requireTarget(value, name);
            // `este` se devuelve prestado: puede cambiar el bloque quien podía hacerlo al llamar.
            if (value.loan?.isMethod) { return memory.lend(value, memory.canLend(value), place); }

            return isBorrowed(value) ? memory.passLoan(value) : memory.moveOut(value, place);
        }
    };
}
