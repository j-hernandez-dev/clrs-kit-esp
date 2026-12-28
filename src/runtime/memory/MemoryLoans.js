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
 *   describePlace: (place: any) => string
 * }} options
 *
 * @typedef {{
 *   block: any, isMutable: boolean, parent: Loan|null, place: any, end: { place: any }|null, pointer: any, isMethod: boolean
 * }} Loan
 * `parent`: el préstamo del que salió, si no lo dio el dueño. `end`: dónde terminó. `isMethod`: es
 * el uso de un método, que dura lo que él.
 * `pointer`: el puntero que lo guarda. Lo que se alcanza con él, como `p.siguiente`, tiene el
 * mismo préstamo y otro puntero.
 */
export function createMemoryLoans({ names, fail, describePlace }) {
    /** Los que no han terminado. */
    const active = new Set();
    /** Los usos de los métodos en marcha. */
    const methods = new Set();
    let mutables = 0;

    /** El préstamo del que salió uno, si sigue activo; si no, el anterior que lo esté. */
    function findParent(loan) {
        // Los que terminaron se saltan una sola vez, aunque una lista larga se recorra prestando cada nodo.
        while (loan.parent !== null && loan.parent.end !== null) { loan.parent = loan.parent.parent; }

        return loan.parent;
    }

    /** Con qué préstamo llega quien llamó a un método; null, si es el dueño. */
    const findCaller = loan => loan?.isMethod ? findParent(loan) : loan;

    function comesFrom(loan, origin) {
        for (let item = loan; item !== null; item = findParent(item)) {
            if (item === origin) { return true; }
        }

        return false;
    }

    /** Si un bloque está dentro de otro, a cualquier profundidad. */
    function isInside(block, container) {
        for (let outer = block.holder; outer !== null; outer = outer.holder) {
            if (outer === container) { return true; }
        }

        return false;
    }

    /** Los compartidos no están dentro de ninguno: cada uno lleva la cuenta de sus propios préstamos. */
    function isWithinShared(block) {
        for (let outer = block; outer !== null; outer = outer.holder) {
            if (outer.isShared) { return true; }
        }

        return false;
    }

    /** Un préstamo activo de algo que posee un bloque. `origin`: con el que se llega a él. */
    function findInside(block, { origin = null, onlyMutable = false } = {}) {
        if (!block.mayOwn || (onlyMutable && mutables === 0)) { return null; }

        // Aquellos de los que salió éste son de bloques que lo contienen: con mucha recursión son casi todos.
        const outside = new Set();

        for (let item = origin; item !== null; item = findParent(item)) { outside.add(item); }

        for (const loan of active) {
            if (!outside.has(loan) && (loan.isMutable || !onlyMutable) && isInside(loan.block, block)) { return loan; }
        }

        return null;
    }

    const findReader = block => [...active].find(loan => !loan.isMutable && loan.block === block);
    /** Un préstamo de ese bloque o un método suyo en marcha, o null. */
    const findDirect = block => block.writer ??
        (block.readers > 0 ? findReader(block) : block.methods > 0 ? [...methods].find(loan => loan.block === block) : null);

    /** Lo mismo, de algo que posee un bloque. */
    function findPart(block) {
        for (const loan of block.mayOwn ? methods : []) {
            if (isInside(loan.block, block)) { return loan; }
        }

        return findInside(block);
    }

    /** Lo que impide cambiar un bloque: también cuentan los préstamos de los bloques que lo contienen. */
    function findBlocker(block, loan) {
        for (let outer = block; outer !== null; outer = outer === loan?.block ? null : outer.holder) {
            if (outer.readers > 0) { return findReader(outer); }
            if (outer.writer !== null && outer.writer !== loan) { return outer.writer; }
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

    function rejectReadOnly({ block, loan }, name) {
        const subject = loan.isMethod ? "El método se llamó con un préstamo"
            : name === null ? "Este préstamo es"
            : loan.block === block ? `${quote(name)} es un préstamo` : `A ${quote(name)} se llega con un préstamo`;

        fail(`${subject} de lectura, que no permite cambiar el bloque. Para eso está «${names.LEND_MUTABLE}».`);
    }

    /**
     * Comprueba que se pueda leer o cambiar un bloque con propiedad.
     *
     * @param {string|null} name cómo se escribió, si se sabe
     */
    function guard(pointer, isWrite, name) {
        const { block } = pointer;
        const loan = findCaller(pointer.loan);

        if (pointer.loan !== null) { requireActive(pointer, name); }
        if (isWrite && pointer.loan?.isMutable === false) { rejectReadOnly(pointer, name); }
        if (active.size === 0) { return; }

        if (isWrite) {
            const blocker = findBlocker(block, loan);

            if (blocker !== null) { rejectConflict(blocker, name); }
        } else if (block.writer !== null && !comesFrom(loan, block.writer)) {
            rejectConflict(block.writer, name);
        }
    }

    function requireActive({ loan }, name) {
        if (loan !== null && loan.end !== null) {
            fail(`${name === null ? "El puntero" : quote(name)} es un préstamo que terminó en ${describePlace(loan.end.place)}.`);
        }
    }

    return {
        guard,
        requireActive,
        rejectConflict,
        findDirect,
        /** Si nada impide un préstamo de escritura. */
        canLend(pointer) {
            const { block } = pointer;
            const loan = findCaller(pointer.loan);

            // Uno de lectura se lo impide a sí mismo.
            return findBlocker(block, loan) === null && findInside(block, { origin: loan }) === null;
        },
        /** Si hay algo prestado, o en uso por un método, de un bloque compartido o de lo que contiene. */
        hasShared: () => [...active, ...methods].some(({ block }) => isWithinShared(block)),
        /** Un préstamo de un bloque o de algo que posee: mientras dure, no puede terminar ni cambiar de dueño. */
        findLoan: block => active.size + methods.size === 0 ? null : findDirect(block) ?? findPart(block),

        /** Los que no han terminado y no guarda ninguna variable. */
        findLoose: held => [...active, ...methods].filter(({ pointer }) => !held.has(pointer)),

        /** @returns {Loan} todavía sin `pointer` */
        begin(pointer, isMutable, place) {
            const { block } = pointer;
            const loan = findCaller(pointer.loan);

            guard(pointer, isMutable, null);

            const inside = active.size === 0 ? null : findInside(block, { origin: loan, onlyMutable: !isMutable });

            if (inside !== null) { rejectConflict(inside, null, { isPart: true }); }

            const started = { block, isMutable, parent: loan, place, end: null, pointer: null, isMethod: false };

            active.add(started);
            if (isMutable) {
                mutables += 1;
                block.writer = started;
            } else {
                block.readers += 1;
            }

            return started;
        },

        /**
         * Empieza un método del bloque. Sólo hace falta que quien lo llama lo pueda leer.
         *
         * @returns {Loan} todavía sin `pointer`
         */
        beginMethod(pointer, name, place) {
            const { block, loan } = pointer;

            guard(pointer, false, name);

            // Su `parent` nunca es otro método: así una recursión larga no alarga cada acceso.
            const started = { block, isMutable: loan?.isMutable ?? true, parent: findCaller(loan), place, end: null, pointer: null, isMethod: true };

            methods.add(started);
            block.methods += 1;

            return started;
        },

        end(loan, place) {
            const { block, isMutable } = loan;

            loan.end = { place };
            if (loan.isMethod) {
                methods.delete(loan);
                block.methods -= 1;

                return;
            }
            active.delete(loan);
            if (!isMutable) {
                block.readers -= 1;

                return;
            }
            mutables -= 1;
            // Vuelve a escribir quien lo había prestado, si sigue activo.
            if (block.writer === loan) {
                const parent = findParent(loan);

                block.writer = parent?.block === block ? parent : null;
            }
        }
    };
}
