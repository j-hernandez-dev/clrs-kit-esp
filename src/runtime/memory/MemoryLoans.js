/**
 * Los préstamos de los bloques con propiedad: cuáles siguen activos y qué impiden.
 *
 * Es autocontenida: ver `createMemoryTypes`.
 *
 * Prestar un bloque presta también lo que posee. Puede haber muchos préstamos de lectura o
 * uno solo de escritura. El de escritura se puede prestar a su vez: mientras tanto espera,
 * igual que el dueño.
 *
 * Un método en marcha usa el bloque con el permiso de quien lo llamó, y sin quitárselo a nadie:
 * sólo impide que el bloque termine o cambie de dueño antes que él.
 *
 * @param {{
 *   names: Record<string, string>,
 *   fail: (message: string) => void,
 *   describePlace: (place: number|null) => string,
 *   blocks: ReturnType<typeof import("./MemoryBlocks.js").createMemoryBlocks>
 * }} options
 *
 * @typedef {{ readers: number, writer: Loan|null, methods: number, holder: number }} Use
 * De un bloque: sus préstamos de lectura, el de escritura y cuántos métodos suyos están en marcha.
 * `holder`: ver `createMemoryBlocks`, que lo guarda.
 *
 * @typedef {{
 *   id: number, serial: number, use: Use, isMutable: boolean, isMethod: boolean, parent: Loan|null, place: number|null,
 *   isEnded: boolean, endPlace: number|null, pointer: any, previous: Loan|null, next: Loan|null
 * }} Loan
 * `id`, `serial`: la ficha y la reserva del bloque prestado. `isMethod`: es el uso de un método, que
 * dura lo que él. `parent`: el préstamo del que salió, si no lo dio el dueño. `endPlace`: dónde terminó.
 * `pointer`: el puntero que lo guarda. Lo que se alcanza con él, como `p.siguiente`, tiene el
 * mismo préstamo y otro puntero. `previous`, `next`: sus vecinos en la lista de los activos.
 */
export function createMemoryLoans({ names, fail, describePlace, blocks }) {
    /**
     * Préstamos por el orden en que empezaron. Se entra y se sale tanto que un `Set` dejaría basura que
     * el recolector tarda en ver: recorrer una lista empieza y termina uno en cada nodo.
     */
    class LoanList {
        size = 0;
        #first = null;
        #last = null;

        add(loan) {
            loan.previous = this.#last;
            if (this.#last === null) { this.#first = loan; } else { this.#last.next = loan; }
            this.#last = loan;
            this.size += 1;
        }

        delete(loan) {
            if (loan.previous === null) { this.#first = loan.next; } else { loan.previous.next = loan.next; }
            if (loan.next === null) { this.#last = loan.previous; } else { loan.next.previous = loan.previous; }
            loan.previous = null;
            loan.next = null;
            this.size -= 1;
        }

        /** El primero que cumple algo, o null. */
        find(isIt) {
            for (let loan = this.#first; loan !== null; loan = loan.next) { if (isIt(loan)) { return loan; } }

            return null;
        }

        filter(isIt) {
            const found = [];

            for (let loan = this.#first; loan !== null; loan = loan.next) { if (isIt(loan)) { found.push(loan); } }

            return found;
        }
    }

    /** Los que no han terminado. */
    const active = new LoanList();
    /** Los usos de los métodos en marcha. */
    const methods = new LoanList();
    let mutables = 0;

    const { useOf } = blocks;
    const areNone = () => active.size === 0 && methods.size === 0;

    /** El préstamo del que salió uno, si sigue activo; si no, el anterior que lo esté. */
    function findParent(loan) {
        // Los que terminaron se saltan una sola vez, aunque una lista larga se recorra prestando cada nodo.
        while (loan.parent !== null && loan.parent.isEnded) { loan.parent = loan.parent.parent; }

        return loan.parent;
    }

    /** Con qué préstamo llega quien llamó a un método; null, si es el dueño. */
    const findCaller = loan => loan !== null && loan.isMethod ? findParent(loan) : loan;

    function comesFrom(loan, origin) {
        for (let item = loan; item !== null; item = findParent(item)) {
            if (item === origin) { return true; }
        }

        return false;
    }

    /** Si lo prestado está dentro de un bloque, a cualquier profundidad. */
    function isInside({ id, serial }, container) {
        // Tras un error puede quedar activo el de un bloque que ya terminó, y su ficha ser de otro.
        if (!blocks.isCurrent(id, serial)) { return false; }
        for (let outer = blocks.holderOf(id); outer > 0; outer = blocks.holderOf(outer)) {
            if (outer === container) { return true; }
        }

        return false;
    }

    /** Los compartidos no están dentro de ninguno: cada uno lleva la cuenta de sus propios préstamos. */
    function isWithinShared({ id, serial }) {
        if (!blocks.isCurrent(id, serial)) { return false; }
        for (let outer = id; outer > 0; outer = blocks.holderOf(outer)) {
            if (blocks.originAt(outer).isShared) { return true; }
        }

        return false;
    }

    /** Un préstamo activo de algo que posee un bloque. `origin`: con el que se llega a él. */
    function findInside(id, { origin = null, onlyMutable = false } = {}) {
        if (!blocks.owns(id) || active.size === 0 || (onlyMutable && mutables === 0)) { return null; }

        // Aquellos de los que salió éste son de bloques que lo contienen: con mucha recursión son casi todos.
        const outside = new Set();

        for (let item = origin; item !== null; item = findParent(item)) { outside.add(item); }

        return active.find(loan => !outside.has(loan) && (loan.isMutable || !onlyMutable) && isInside(loan, id));
    }

    const findReader = use => active.find(loan => !loan.isMutable && loan.use === use);

    /** Un préstamo de ese bloque o un método suyo en marcha, o null. */
    function findDirect(id) {
        const use = useOf(id);

        return use === null ? null : use.writer ??
            (use.readers > 0 ? findReader(use) : use.methods > 0 ? methods.find(loan => loan.use === use) : null);
    }

    /** Lo mismo, de algo que posee un bloque. */
    const findPart = id => (blocks.owns(id) ? methods.find(loan => isInside(loan, id)) : null) ?? findInside(id);

    /** Lo que impide cambiar un bloque: también cuentan los préstamos de los bloques que lo contienen. */
    function findBlocker(id, loan) {
        const last = loan === null ? 0 : loan.id;

        for (let outer = id; outer > 0; outer = outer === last ? 0 : blocks.holderOf(outer)) {
            const use = useOf(outer);

            if (use !== null && use.readers > 0) { return findReader(use); }
            if (use !== null && use.writer !== null && use.writer !== loan) { return use.writer; }
        }

        return null;
    }

    /** `(*p).campo` habla de `*p`. */
    const quote = name => `«${String(name).replace(/^\((.*)\)$/u, "$1")}»`;

    /** @param {{ isPart?: boolean }} [options] `isPart`: lo prestado es algo que posee el bloque. */
    function rejectConflict(loan, name, { isPart = false } = {}) {
        const subject = isPart
            ? `Algo que posee ${name === null ? "este bloque" : quote(name)}`
            : name === null ? "Este bloque" : quote(name);

        if (loan.isMethod) {
            fail(`${subject} tiene en marcha el método que se llamó en ${describePlace(loan.place)}. ` +
                "Hasta que termine no se puede transferir ni liberar.");
        }

        fail(`${subject} está prestado para ${loan.isMutable ? "escribir" : "leer"} desde ${describePlace(loan.place)}. ` +
            `Mientras dure ese préstamo no se puede ${loan.isMutable ? "usar de otra forma" : "cambiar, transferir ni liberar"}.`);
    }

    function rejectReadOnly({ id, loan }, name) {
        const subject = loan.isMethod ? "El método se llamó con un préstamo"
            : name === null ? "Este préstamo es"
            : loan.id === id ? `${quote(name)} es un préstamo` : `A ${quote(name)} se llega con un préstamo`;

        fail(`${subject} de lectura, que no permite cambiar el bloque. Para eso está «${names.LEND_MUTABLE}».`);
    }

    /**
     * Comprueba que se pueda leer o cambiar un bloque con propiedad.
     *
     * @param {string|null} name cómo se escribió, si se sabe
     */
    function guard(pointer, isWrite, name) {
        const { id, loan } = pointer;

        if (loan !== null) {
            requireActive(pointer, name);
            if (isWrite && !loan.isMutable) { rejectReadOnly(pointer, name); }
        }
        if (active.size > 0) {
            const caller = findCaller(loan);

            if (isWrite) {
                guardWrite(id, caller, name);
            } else {
                const writer = useOf(id)?.writer ?? null;

                if (writer !== null && !comesFrom(caller, writer)) { rejectConflict(writer, name); }
            }
        }
    }

    /** Lo mismo, para cambiar un bloque al que se llega con un préstamo, o como dueño si es null. */
    function guardWrite(id, loan, name) {
        const blocker = active.size === 0 ? null : findBlocker(id, loan);

        if (blocker !== null) { rejectConflict(blocker, name); }
    }

    function requireActive({ loan }, name) {
        if (loan !== null && loan.isEnded) {
            fail(`${name === null ? "El puntero" : quote(name)} es un préstamo que terminó en ${describePlace(loan.endPlace)}.`);
        }
    }

    /** @returns {Loan} todavía sin `pointer` */
    function start({ id, serial }, parent, place, isMutable, isMethod) {
        // Los que ya terminaron no hacen falta, y recorrer una lista prestando cada nodo los iría encadenando todos.
        if (parent !== null) { findParent(parent); }

        return {
            id, serial, use: useOf(id) ?? blocks.startUse(id), isMutable, isMethod, parent, place,
            isEnded: false, endPlace: null, pointer: null, previous: null, next: null
        };
    }

    return {
        guard,
        guardWrite,
        requireActive,
        rejectConflict,
        findDirect,
        /** Si no hay nada prestado ni ningún método en marcha. */
        areNone,
        /** Si nada impide un préstamo de escritura. */
        canLend({ id, loan }) {
            const caller = findCaller(loan);

            // Uno de lectura se lo impide a sí mismo.
            return findBlocker(id, caller) === null && findInside(id, { origin: caller }) === null;
        },
        /** Si hay algo prestado, o en uso por un método, de un bloque compartido o de lo que contiene. */
        hasShared: () => (active.find(isWithinShared) ?? methods.find(isWithinShared)) !== null,
        /** Un préstamo de un bloque o de algo que posee: mientras dure, no puede terminar ni cambiar de dueño. */
        findLoan: id => areNone() ? null : findDirect(id) ?? findPart(id),

        /** Los que no han terminado y no guarda ninguna variable. */
        findLoose(held) {
            const isLoose = ({ pointer }) => !held.has(pointer);

            return [...active.filter(isLoose), ...methods.filter(isLoose)];
        },

        /** @returns {Loan} todavía sin `pointer` */
        begin(pointer, isMutable, place) {
            const loan = findCaller(pointer.loan);

            guard(pointer, isMutable, null);

            const inside = findInside(pointer.id, { origin: loan, onlyMutable: !isMutable });

            if (inside !== null) { rejectConflict(inside, null, { isPart: true }); }

            const started = start(pointer, loan, place, isMutable, false);

            active.add(started);
            if (isMutable) {
                mutables += 1;
                started.use.writer = started;
            } else {
                started.use.readers += 1;
            }

            return started;
        },

        /**
         * Empieza un método del bloque. Sólo hace falta que quien lo llama lo pueda leer.
         *
         * @returns {Loan} todavía sin `pointer`
         */
        beginMethod(pointer, name, place) {
            const { loan } = pointer;

            guard(pointer, false, name);

            // Su `parent` nunca es otro método: así una recursión larga no alarga cada acceso.
            const started = start(pointer, findCaller(loan), place, loan === null || loan.isMutable, true);

            methods.add(started);
            started.use.methods += 1;

            return started;
        },

        end(loan, place) {
            const { id, use } = loan;

            loan.isEnded = true;
            loan.endPlace = place;
            if (loan.isMethod) {
                methods.delete(loan);
                use.methods -= 1;
            } else {
                active.delete(loan);
                if (loan.isMutable) {
                    mutables -= 1;
                    // Vuelve a escribir quien lo había prestado, si sigue activo.
                    if (use.writer === loan) {
                        const parent = findParent(loan);

                        use.writer = parent !== null && parent.use === use ? parent : null;
                    }
                } else {
                    use.readers -= 1;
                }
            }
            if (use.readers === 0 && use.writer === null && use.methods === 0 && useOf(id) === use) { blocks.endUse(id); }
        }
    };
}
