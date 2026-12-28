/**
 * La memoria de un programa: sus bloques, los punteros a ellos y lo que contienen.
 *
 * Es autocontenida: ver `createMemoryTypes`.
 *
 * Reparte el trabajo entre `createMemorySpace` (qué direcciones están libres), `createMemoryBytes`
 * (qué hay en cada una), `createMemoryBlocks` (qué bloques hay), `createMemoryLoans` (qué está prestado)
 * y `createMemoryErrors` (cómo se explica un error). Aquí están los punteros y las reglas.
 *
 * Un puntero recuerda su reserva, no sólo una dirección. Por eso se reconoce el que caducó aunque
 * otro bloque ocupe ya el mismo sitio, también si estaba guardado dentro de la memoria: ver `linkTo`.
 *
 * Todo lo que un programa lee o escribe pasa por `locate` o, si es el campo de una
 * estructura, por `locateField` o `hasElement`.
 *
 * Un bloque con propiedad tiene un solo dueño, que es quien guarda su puntero: una
 * variable u otro bloque con propiedad. Cada dueño es un `Pointer` distinto, así que al
 * pasar la propiedad se distingue el que la perdió. Los bloques manuales nunca se liberan
 * solos, y por eso no pueden ser dueños de otro.
 *
 * Un bloque compartido tiene varios dueños y se libera con el último. Las referencias
 * débiles también apuntan a él, sin contar como dueñas.
 *
 * @param {{
 *   names: Record<string, string>,
 *   values: ReturnType<typeof import("../../language/ValueRules.js").createValueRules>,
 *   createSpace: typeof import("./MemorySpace.js").createMemorySpace,
 *   createBytes: typeof import("./MemoryBytes.js").createMemoryBytes,
 *   createBlocks: typeof import("./MemoryBlocks.js").createMemoryBlocks,
 *   createLoans: typeof import("./MemoryLoans.js").createMemoryLoans,
 *   createErrors: typeof import("./MemoryErrors.js").createMemoryErrors,
 *   describePlace: (place: number|null) => string,
 *   group: (number: number) => string,
 *   limit?: number
 * }} options
 * `names`: nombres públicos de las funciones, para los mensajes.
 * `group`: un número con sus cifras separadas de tres en tres.
 * `describePlace`: dónde ocurrió algo, como «la línea 4». Recibe lo mismo que
 * `reserve`, `resize` y `release`, que sólo lo guardan: un número, o null si no se sabe.
 */
export function createMemoryManager({
    names, values, createSpace, createBytes, createBlocks, createLoans, createErrors, describePlace, group, limit = 2 ** 30
}) {
    /** Por qué un puntero dejó de servir. */
    const Cause = Object.freeze({ RELEASED: "released", ENDED: "ended", RESIZED: "resized", MOVED: "moved", LEFT: "left" });
    /** Quién tiene un bloque, si no es otro bloque: ver `createMemoryBlocks`. */
    const NOBODY = 0;
    const VARIABLE = -1;
    // Las clases de enlace: ver `linkTo`. Van en sus últimos bits.
    const PLAIN = 0;
    const WEAK = 1;
    const APART = 2;
    const KIND = 3;
    const KIND_BITS = 2;
    let inUse = 0;
    let peak = 0;
    /** Cuántos bloques compartidos quedan. */
    let sharedBlocks = 0;

    const space = createSpace({ limit });
    const bytes = createBytes();
    const blocks = createBlocks();
    const loans = createLoans({ names, fail, describePlace, blocks });
    const { hasValue } = bytes;

    class Pointer {
        /**
         * `id`, `serial`: la ficha de su bloque y el número de su reserva. `origin`: cómo se reservó o, si apunta
         * a un campo, lo que mide el campo. `loan`: el préstamo con el que se llega al bloque, o null si es del
         * dueño o de la memoria manual. `holder`: de un dueño de un bloque compartido, quién guarda este puntero;
         * los demás dueños tienen el suyo.
         *
         * `detail`: null si está en un elemento de su bloque, que es lo normal. Si no, `OUTSIDE`, un `Field`, un
         * `Ending` o, en un dueño compartido que está guardado en la memoria, en qué dirección.
         */
        constructor(id, serial, address, origin, loan = null, holder = NOBODY, detail = null) {
            this.id = id;
            this.serial = serial;
            this.address = address;
            this.origin = origin;
            this.loan = loan;
            this.holder = holder;
            this.detail = detail;
        }

        /** Lo distingue de cualquier otro objeto, también desde otra función autocontenida. */
        get isMemoryPointer() { return true; }

        /** Como se escribe en CLRS. */
        toString() {
            const cause = hasLeft(this) ? endingOf(this).cause : null;

            return cause === Cause.MOVED ? "transferido"
                : cause === Cause.LEFT ? "ya no es dueño"
                    : this.loan !== null && this.loan.isEnded ? "préstamo terminado" : `0x${this.address.toString(16)}`;
        }

        /** Una operación que no es de punteros, como `p * 2`: JavaScript operaría con su texto. */
        [Symbol.toPrimitive](hint) {
            return hint === "string"
                ? this.toString()
                : fail("Un puntero sólo se puede avanzar con «+» y «-», restar a otro o comparar.");
        }
    }

    /**
     * El campo de un elemento, para los punteros que da «Direccion(nodo.campo)»: se usa
     * como un bloque de un solo elemento, y caduca con el suyo.
     */
    class Field {
        constructor(name, address, whole) {
            this.name = name;
            this.address = address;
            /** El origen del bloque. */
            this.whole = whole;
        }
    }

    /** Un puntero que dejó de ser dueño, aunque su bloque siga existiendo. */
    class Ending {
        constructor(cause, place) {
            this.cause = cause;
            this.place = place;
        }
    }

    /** Un puntero de la memoria manual que no está en ningún elemento, como el que queda al terminar un recorrido. */
    const OUTSIDE = Object.freeze({ isOutside: true });
    /** El de un dueño compartido cuyo sitio ocupa ya otro valor. */
    const REPLACED = Object.freeze(new Ending(Cause.LEFT, null));

    const isPointer = value => value instanceof Pointer;
    /** Un puntero que tiene la propiedad de su bloque. */
    const isOwner = value => isPointer(value) && value.origin.isOwner && value.loan === null;
    /** Un préstamo, o lo que se alcanza con él. */
    const isBorrowed = value => isPointer(value) && value.loan !== null;

    function fail(message) { values.fail(message); }

    // --- Dónde está un puntero ------------------------------------------------------

    /** Dónde empieza aquello en lo que se mueve un puntero: su bloque o el campo al que apunta. */
    const startOf = ({ id, detail }) => detail instanceof Field ? detail.address : blocks.addressOf(id);

    /** Cuántos elementos tiene. */
    const lengthOf = ({ id, detail }) => detail instanceof Field ? 1 : blocks.countOf(id);

    /** En qué elemento está, contados desde el primero. */
    const indexOf = pointer => (pointer.address - startOf(pointer)) / pointer.origin.size;

    /** El campo al que apunta, o null. */
    const fieldOf = ({ detail }) => detail instanceof Field ? detail.name : null;

    /** Cómo se reservó su bloque. */
    const wholeOf = ({ origin, detail }) => detail instanceof Field ? detail.whole : origin;

    /** Si un dueño compartido, que se leyó de la memoria, sigue guardado ahí o salió con `Transferir`: ver `takeFrom`. */
    function isStored({ id, serial, holder, detail: address }) {
        const start = blocks.isAlive(holder) ? blocks.addressOf(holder) : Infinity;

        if (address < start || address >= start + blocks.sizeOf(holder)) { return false; }

        const link = bytes.linkAt(address);

        return link === (id << KIND_BITS | PLAIN) >>> 0 || (link === 0 && bytes.targetAt(address) === id && blocks.isCurrent(id, serial));
    }

    /** Si dejó de ser dueño, aunque su bloque siga. */
    const hasLeft = pointer => pointer.detail instanceof Ending || (typeof pointer.detail === "number" && !isStored(pointer));

    /** Por qué ya no sirve un puntero, como `{ cause, place }`, o null si sirve. Que terminara su préstamo es otra cosa. */
    function endingOf(pointer) {
        if (hasLeft(pointer)) { return pointer.detail instanceof Ending ? pointer.detail : REPLACED; }

        return blocks.isCurrent(pointer.id, pointer.serial) ? null : blocks.endingOf(pointer.serial);
    }

    const {
        countElements, describeCount, describeRelease, describeLeaving, describeEnd, adviseValue,
        rejectFull, rejectLoosePointer, rejectAccess, rejectWhole, rejectField, rejectMethod, rejectEmpty,
        requireTarget, requireSimple, requireCount, requireBlock
    } = createErrors({
        names, values, describePlace, group, Cause, requireActive: loans.requireActive,
        state: { isPointer, isBorrowed, startOf, lengthOf, indexOf, fieldOf, wholeOf, endingOf }
    });

    // --- Bloques --------------------------------------------------------------------

    function addBlock(origin, address, count) {
        const id = blocks.add(origin, address, count);

        inUse += count * origin.size;
        if (inUse > peak) { peak = inUse; }
        if (origin.isShared) { sharedBlocks += 1; }

        return new Pointer(id, blocks.serialOf(id), address, origin);
    }

    /** Sus bytes siguen ocupados: los deja libres quien lo llama. `ending`: ver `findEnding`. */
    function endBlock(id, ending) {
        inUse -= blocks.sizeOf(id);
        if (blocks.originAt(id).isShared) { sharedBlocks -= 1; }
        // Tras un error puede terminar aunque tuviera algo prestado.
        if (blocks.useOf(id) !== null) { blocks.endUse(id); }
        blocks.end(id, ending);
    }

    /** @returns {number|null} la dirección, o null si no hay memoria. `isZeroed`: ver `occupy`. */
    function allocate(size, alignment, isZeroed = false) {
        const address = size > limit ? null : space.reserve(size, alignment);

        if (address !== null && !bytes.occupy(address, size, isZeroed)) {
            space.release(address, size);

            return null;
        }

        return address;
    }

    /** Lo que ocupa un bloque de verdad. */
    const sizeOf = id => space.roundUp(blocks.sizeOf(id));

    /** Libera un bloque y todo lo que posee. No es recursiva: una lista larga agotaría la pila. */
    function releaseAll(first, cause, place = null) {
        const ending = blocks.findEnding(cause, place);
        /** Los que quedan por liberar: sólo hace falta si alguno contenía punteros. */
        let pending = null;

        for (let id = first; id !== undefined; id = pending?.pop()) {
            const address = blocks.addressOf(id);
            const size = sizeOf(id);

            if (blocks.points(id)) {
                pending ??= [];
                leaveLinks(id, pending);
            }
            endBlock(id, ending);
            bytes.vacate(address, size);
            space.release(address, size);
        }
    }

    /** Los punteros que contiene un bloque dejan de estar guardados. `orphans`: a los que se quedan sin dueño. */
    function leaveLinks(id, orphans) {
        forEachLink(id, link => { if (leaveLink(link)) { orphans.push(link >>> KIND_BITS); } });
    }

    /**
     * Un puntero deja de ser dueño de un bloque compartido.
     *
     * @returns {boolean} si era el último
     */
    function leave(pointer, place = null) {
        const { id, holder, detail: address } = pointer;

        pointer.detail = new Ending(Cause.LEFT, place);
        // Donde estaba guardado sigue el mismo puntero, que ahora dice cuándo dejó de serlo.
        if (typeof address === "number") {
            bytes.storeLink(address, pointer.address, linkTo(holder, pointer));
            blocks.unlink(id);
        }

        return blocks.changeOwners(id, -1) === 0;
    }

    /**
     * @param {import("../../language/MemoryTypes.js").MemoryType} type
     * @param {number} count
     * @param {{ isZeroed?: boolean, alignment?: number, isOwned?: boolean, isShared?: boolean, name?: string }} [options]
     * `isOwned`: con propiedad. `isShared`: además, puede tener varios dueños. `name`: la función que lo pide, para los mensajes.
     * @param {number|null} [place]
     * @returns {Pointer|null} null si no hay memoria; con propiedad, es un error
     */
    function reserve(type, count, { isZeroed = false, alignment = 16, isShared = false, isOwned = isShared, name = names.RESERVE } = {}, place = null) {
        requireCount(count, name);
        if (alignment !== 16 && (!Number.isInteger(alignment) || alignment < 1 || !Number.isInteger(Math.log2(alignment)))) {
            fail(`La alineación debe ser una potencia de dos, como 16 o 64, y es ${values.write(alignment)}.`);
        }

        const size = space.roundUp(count * type.size);
        // Un bloque ya empieza en un múltiplo de 16.
        const multiple = Math.max(16, alignment);
        const address = allocate(size, multiple, isZeroed);

        if (address === null) { return isOwned ? rejectFull(count * type.size, name, { inUse, limit }) : null; }
        if (isZeroed) { clearRest(address + count * type.size, address + size); }

        return addBlock(blocks.originOf(type, place, multiple, isOwned, isShared), address, count);
    }

    function release(pointer, place = null) {
        if (pointer != null) {
            requireWholeBlock(pointer, names.RELEASE);
            if (!pointer.origin.isShared || leave(pointer, place)) { releaseAll(pointer.id, Cause.RELEASED, place); }
        }
    }

    /** El bloque que una función va a terminar: con propiedad, sólo puede su dueño y sin nada prestado. */
    function requireWholeBlock(pointer, name) {
        requireBlock(pointer, name);

        const { origin: { isOwned, isShared, isWeak }, holder } = pointer;

        if (isBorrowed(pointer)) {
            fail(`«${name}» necesita el dueño del bloque, y recibió un préstamo.` +
                (name === names.RELEASE && !pointer.loan.isMethod ? ` «${names.END_LOAN}» lo termina sin liberar el bloque.` : ""));
        }
        if (isWeak) { fail(`«${name}» necesita un dueño del bloque, y recibió una referencia débil.`); }
        if (isShared) {
            // Lo que cambia es el sitio que lo guarda: el bloque puede tener otros dueños.
            if (holder > 0) { loans.guardWrite(holder, null, null); }
        } else if (isOwned) {
            loans.guard(pointer, true, null);
        }
        requireEnding(pointer.id, null);
    }

    /** Un dueño no puede terminar si con él se liberaría algo prestado. */
    function requireEnding(id, name) {
        const loan = findEndingLoan(id);

        if (loan !== null) { loans.rejectConflict(loan, name, { isPart: loan.id !== id }); }
    }

    /** Un préstamo que impide que termine un dueño de un bloque, o null. */
    function findEndingLoan(id) {
        if (loans.areNone()) { return null; }

        const { isOwned, isShared } = blocks.originAt(id);

        return !isOwned || (isShared && blocks.ownersOf(id) > 1) ? null
            : loans.findLoan(id) ?? (blocks.owns(id) && loans.hasShared() ? findDoomedLoan(id) : null);
    }

    /** Lo mismo entre los bloques compartidos que se quedarían sin dueños, a cualquier profundidad. */
    function findDoomedLoan(first) {
        const remaining = new Map();
        const pending = [first];

        for (const id of pending) {
            const loan = loans.findDirect(id);

            if (loan !== null) { return loan; }
            forEachOwned(id, inner => {
                const { isShared } = blocks.originAt(inner);

                if (isShared) { remaining.set(inner, (remaining.get(inner) ?? blocks.ownersOf(inner)) - 1); }
                if (!isShared || remaining.get(inner) === 0) { pending.push(inner); }
            });
        }

        return null;
    }

    /**
     * Crece o encoge donde está si puede; si no, se muda. Los punteros anteriores
     * dejan de valer en los dos casos, para que un programa no dependa de la suerte.
     *
     * @returns {Pointer|null} null si no hay memoria, y el bloque sigue como estaba; con
     * propiedad, es un error
     */
    function resize(pointer, count, place = null) {
        const name = names.RESIZE;

        requireWholeBlock(pointer, name);

        const { id, address: previous, origin: { type, alignment, isOwned, isShared } } = pointer;

        if (isShared) { fail(`«${name}» no cambia un bloque compartido, porque sus otros dueños se quedarían con el anterior.`); }
        requireCount(count, name);

        const [owns, points] = [blocks.owns(id), blocks.points(id)];
        const size = space.roundUp(count * type.size);
        const previousSize = sizeOf(id);
        const kept = Math.min(size, previousSize);
        // Los punteros que ya no caben. Encoger siempre se puede, así que no hará falta devolverlos.
        const lost = points && count < blocks.countOf(id) ? listLinks(id, count) : [];
        const stays = resizeInPlace(previous, previousSize, size);
        const address = stays ? previous : allocate(size, alignment);

        if (address === null) { return isOwned ? rejectFull(count * type.size, name, { inUse, limit }) : null; }

        const ending = blocks.findEnding(Cause.RESIZED, place);

        // Al mudarse, el bloque viejo y el nuevo existen a la vez, y cuenta para el máximo.
        if (stays) { endBlock(id, ending); }

        const next = addBlock(blocks.originOf(type, place, alignment, isOwned, false), address, count);

        if (!stays) {
            bytes.copy(address, previous, kept, 16);
            endBlock(id, ending);
            bytes.vacate(previous, previousSize);
            space.release(previous, previousSize);
        }
        clearRest(address + count * type.size, address + size);

        // Los punteros que contenía van con sus bytes, y lo que poseía cambia de dueño.
        if (points) { blocks.setPoints(next.id); }
        if (owns) {
            blocks.setOwns(next.id);
            forEachOwned(next.id, inner => { if (!blocks.originAt(inner).isShared) { blocks.setHolder(inner, next.id); } });
        }
        lost.forEach(dropLink);

        return next;
    }

    /** Falso si lo que sigue está ocupado, o si el equipo no tiene más memoria. */
    function resizeInPlace(address, size, nextSize) {
        if (nextSize > limit || !space.resize(address, size, nextSize)) { return false; }
        if (nextSize < size) {
            bytes.vacate(address + nextSize, size - nextSize);
        } else if (nextSize > size && !bytes.occupy(address + size, nextSize - size)) {
            space.resize(address, nextSize, size);

            return false;
        }

        return true;
    }

    /** El redondeo a 16 deja bytes tras el último elemento, que no tienen valor. */
    function clearRest(start, end) {
        for (let address = start; address < end; address += 1) { bytes.setValue(address, false); }
    }

    // --- Punteros guardados en la memoria ---------------------------------------------

    /**
     * Un puntero ocupa ocho bytes: la dirección a la que apunta y un enlace, que dice de qué bloque es. El enlace
     * es la ficha del bloque y, en los dos últimos bits, su clase; 0 es NULO. La ficha no se vuelve a usar mientras
     * alguno lleve a ella, y por eso basta para saber si el bloque sigue siendo el mismo.
     *
     * Los que no caben así, como uno que caducó antes de guardarse, van aparte, y su enlace dice en qué posición.
     */
    const apart = [];
    const freeApart = [];

    function linkTo(container, pointer) {
        const { id, serial, origin, detail } = pointer;

        blocks.setPoints(container);
        if (detail === null && blocks.isCurrent(id, serial)) {
            blocks.link(id);

            return id << KIND_BITS | (origin.isWeak ? WEAK : PLAIN);
        }

        const position = freeApart.pop() ?? apart.length;

        apart[position] = pointer;

        return position << KIND_BITS | APART;
    }

    /** Otro enlace al mismo sitio, para guardarlo en un bloque. */
    function copyLink(container, link) {
        if (link === 0) { return 0; }
        if ((link & KIND) === APART) { return linkTo(container, apart[link >>> KIND_BITS]); }
        blocks.setPoints(container);
        blocks.link(link >>> KIND_BITS);

        return link;
    }

    /**
     * Un enlace deja de estar guardado.
     *
     * @returns {boolean} si con él se queda sin dueño su bloque, que hay que liberar
     */
    function leaveLink(link) {
        const id = link >>> KIND_BITS;

        if ((link & KIND) === APART) {
            apart[id] = null;
            freeApart.push(id);

            return false;
        }

        const { isOwned, isShared } = blocks.originAt(id);
        const isLast = (link & KIND) === PLAIN && isOwned && blocks.isAlive(id) && (!isShared || blocks.changeOwners(id, -1) === 0);

        blocks.unlink(id);

        return isLast;
    }

    /** Lo mismo, y libera su bloque si hace falta. */
    function dropLink(link) {
        if (link !== 0 && leaveLink(link)) { releaseAll(link >>> KIND_BITS, Cause.ENDED); }
    }

    /** El enlace que hay en una dirección, o 0 si es NULO o no tiene valor. */
    const linkIn = address => Math.max(0, bytes.linkAt(address));

    /** Los de un bloque que no son NULO, desde uno de sus elementos. */
    function forEachLink(id, visit, first = 0) {
        const { size, pointers } = blocks.originAt(id);
        const start = blocks.addressOf(id);
        const count = blocks.countOf(id);

        for (let position = first; position < count; position += 1) {
            for (const offset of pointers) {
                const address = start + position * size + offset;
                const link = linkIn(address);

                if (link !== 0) { visit(link, address); }
            }
        }
    }

    function listLinks(id, first) {
        const links = [];

        forEachLink(id, link => { links.push(link); }, first);

        return links;
    }

    /** Si es de un dueño, aunque su bloque ya se haya liberado. */
    const isOwnerLink = link => (link & KIND) === APART ? isOwner(apart[link >>> KIND_BITS])
        : (link & KIND) === PLAIN && link !== 0 && blocks.originAt(link >>> KIND_BITS).isOwned;

    /** Las fichas de los bloques que posee otro y siguen sin liberar. Uno compartido puede salir varias veces. */
    function forEachOwned(id, visit) {
        if (blocks.owns(id)) {
            forEachLink(id, link => {
                if ((link & KIND) === PLAIN && isOwnerLink(link) && blocks.isAlive(link >>> KIND_BITS)) { visit(link >>> KIND_BITS); }
            });
        }
    }

    /**
     * El puntero que hay en una dirección, o `undefined` si no tiene valor.
     *
     * @param {number} container la ficha del bloque que lo guarda
     * @param {any} loan el préstamo con el que se llega a él, o null
     */
    function loadPointer(container, address, loan) {
        const link = bytes.linkAt(address);

        if (link <= 0) { return link === 0 ? null : undefined; }

        const id = link >>> KIND_BITS;

        if ((link & KIND) === PLAIN) {
            const origin = blocks.originAt(id);

            if (!origin.isOwned) { return new Pointer(id, blocks.serialOf(id), bytes.targetAt(address), origin, null, NOBODY, null); }
        }

        return loadOwned(container, address, loan, link);
    }

    /**
     * Lo mismo, si es de un bloque con propiedad o está aparte.
     *
     * Lo que se alcanza con un préstamo llega prestado: ni se puede guardar ni permite más que él.
     * Uno compartido lleva sus propios préstamos, y no depende del que lo contiene.
     */
    function loadOwned(container, address, loan, link) {
        const id = link >>> KIND_BITS;

        if ((link & KIND) === APART) {
            const { serial, address: target, origin, holder, detail } = apart[id];

            return loan !== null && isOwner(apart[id]) && !origin.isShared
                ? new Pointer(apart[id].id, serial, target, origin, loan, holder, detail)
                : apart[id];
        }

        const known = blocks.originAt(id);
        const origin = (link & KIND) === WEAK ? known.weak : known;

        return origin.isOwner && origin.isShared
            ? new Pointer(id, blocks.serialOf(id), bytes.targetAt(address), origin, null, container, address)
            : new Pointer(id, blocks.serialOf(id), bytes.targetAt(address), origin, origin.isOwner ? loan : null, NOBODY, null);
    }

    /** Guarda un puntero, o NULO, que ya se comprobó. Si ahí había un dueño, lo que poseía se libera. */
    function storePointer(container, address, value) {
        const replaced = linkIn(address);

        if (isBorrowed(value)) { rejectStoredLoan(); }
        requireReplacing(replaced);
        if (isOwner(value)) {
            hold(value, container);
            blocks.setOwns(container);
        }
        if (value == null) { bytes.storeLink(address, 0, 0); } else { bytes.storeLink(address, value.address, linkTo(container, value)); }
        dropLink(replaced);
    }

    /** No se puede escribir sobre un dueño si con él se liberaría algo prestado. */
    function requireReplacing(link) {
        if ((link & KIND) === PLAIN && isOwnerLink(link) && blocks.isAlive(link >>> KIND_BITS)) { requireEnding(link >>> KIND_BITS, null); }
    }

    // --- Lectura y escritura ----------------------------------------------------------

    /** Si es un puntero a un elemento de su bloque, sin nada más que mirar en él. */
    const isPlain = target => target != null && target.detail === null;

    /**
     * La dirección del elemento `index` contado desde el puntero. `label`: ver `read`.
     *
     * @param {string} name
     * @param {string} [label]
     */
    function locate(target, index, name, label) {
        if (isPlain(target) && Number.isInteger(index)) {
            const address = target.address + index * target.origin.size;

            if (blocks.contains(target.id, target.serial, address)) { return address; }
        }

        return locateFurther(target, index, name, label);
    }

    /** Lo mismo desde un puntero que está fuera de su bloque, en un campo o guardado en la memoria. Si no, es un error. */
    function locateFurther(target, index, name, label) {
        if (isPointer(target) && Number.isInteger(index) && endingOf(target) === null) {
            const position = indexOf(target) + index;

            if (position >= 0 && position < lengthOf(target)) { return target.address + index * target.origin.size; }
        }

        return rejectAccess(target, index, name, label);
    }

    /**
     * El puntero que resulta de avanzar o retroceder. Como en C, puede quedar justo
     * después del último elemento, aunque ahí no se lea nada.
     *
     * @param {string|null} [name] la variable que lo guarda, si se sabe
     * @param {boolean} [isLoop]
     * Lo avanza un `para`, que siempre da un paso más allá de su límite. Ese puntero no llega
     * a usarse, y si se usa es un error.
     */
    function move(target, count, name = null, isLoop = false) {
        if (isPlain(target) && Number.isInteger(count) && !target.origin.isOwned) {
            const { id, serial, origin } = target;
            const address = target.address + count * origin.size;

            if (blocks.contains(id, serial, address)) { return new Pointer(id, serial, address, origin); }
        }

        return moveFurther(target, count, name, isLoop);
    }

    /** Lo mismo hasta quedar fuera del bloque, o desde fuera. */
    function moveFurther(target, count, name, isLoop) {
        requireTarget(target, name);

        const { id, serial, origin, detail } = target;
        const field = fieldOf(target);
        const length = lengthOf(target);
        const index = indexOf(target) + count;

        if (!Number.isInteger(count)) {
            fail(`Un puntero avanza un número entero de elementos, y recibió ${describeCount(count)}.`);
        }
        if (origin.isOwned) { rejectLoosePointer(target, name, name === null ? undefined : `Usa sus índices, como en «${name}[${index}]»`); }
        if (!isLoop && (index < 0 || index > length)) {
            fail(field !== null
                ? `El puntero apunta sólo al campo «${field}»: no llega a los demás.`
                : `El puntero quedaría en el elemento ${index} de un bloque que tiene ${countElements(length)}. ` +
                    "Sólo puede llegar hasta justo después del último.");
        }

        return new Pointer(id, serial, target.address + count * origin.size, origin, null, NOBODY,
            field !== null ? detail : index >= 0 && index < length ? null : OUTSIDE);
    }

    /** Lo que hay en una dirección, o `undefined` si no tiene valor. `target`: el puntero con el que se llega a ella. */
    const load = (target, format, address) => format === "pointer"
        ? loadPointer(target.id, address, target.loan)
        : bytes.load(format, address);

    /**
     * `nombre[índice]`, o `*nombre` si se da `label`: cómo se escribió, para los mensajes.
     *
     * @param {string} name
     * @param {string} [label]
     */
    function read(target, index, name, label) {
        const address = locate(target, index, name, label);
        const { format, isOwned } = target.origin;

        if (isOwned) { loans.guard(target, false, name); }

        const value = format === null ? undefined : load(target, format, address);

        return value !== undefined ? value : rejectRead(target, label ?? `${name}[${index}]`);
    }

    function rejectRead(target, label) {
        if (target.origin.format === null) { rejectWhole(target.origin.type, label); }
        rejectEmpty(target, label);
    }

    /** `nombre[índice] = valor`, o `*nombre = valor` */
    function write(target, index, value, name, label) {
        const address = locate(target, index, name, label);
        const { type, format, isOwned } = target.origin;

        if (isOwned) { loans.guard(target, true, name); }
        if (format === null) { rejectWhole(type, label ?? `${name}[${index}]`); }
        store(target.id, type, address, value);
    }

    /** Guarda un valor si el tipo lo admite. `container`: la ficha del bloque. */
    function store(container, type, address, value) {
        if (type.isPointer) {
            requireValue(type, value);
            storePointer(container, address, value);
        } else if (!bytes.store(type.format, address, value)) {
            requireValue(type, value);
        }
    }

    function requireValue(type, value) {
        const problem = type.explain(value);

        if (problem !== null) { fail(problem); }
    }

    // --- Campos --------------------------------------------------------------------------

    /** Un campo de la estructura a la que apunta un puntero: su tipo y dónde está dentro de ella. */
    function locateField(target, field, name) {
        if (isPlain(target) ? blocks.isCurrent(target.id, target.serial) : isStoredOwner(target)) {
            const part = findField(target.origin, field);

            if (part !== null) { return part; }
        }

        return rejectField(target, field, name);
    }

    /** Son pocos: mirarlos uno a uno es lo más rápido. */
    function findField({ fields }, name) {
        for (let position = 0; position < fields.length; position += 1) {
            if (fields[position].name === name) { return fields[position]; }
        }

        return null;
    }

    /** Un dueño compartido que se leyó de la memoria y sigue ahí: también apunta a un elemento. */
    const isStoredOwner = target => isPointer(target) && typeof target.detail === "number" && endingOf(target) === null;

    /** `nombre.campo` */
    function readField(target, field, name) {
        const { format, offset } = locateField(target, field, name);

        if (target.origin.isOwned) { loans.guard(target, false, name); }

        const value = load(target, format, target.address + offset);

        if (value === undefined) {
            rejectEmpty(target, `${name}.${field}`, lengthOf(target) === 1 ? "" : ` Es del elemento ${indexOf(target)} de su bloque.`);
        }

        return value;
    }

    /** `nombre.campo = valor` */
    function writeField(target, field, value, name) {
        const { type, offset } = locateField(target, field, name);

        if (target.origin.isOwned) { loans.guard(target, true, name); }
        store(target.id, type, target.address + offset, value);
    }

    // `nombre[índice].campo` se puede hacer en dos pasos, con `pointTo` y luego `readField` o `writeField`. Esto lo hace en
    // uno en el caso corriente, sin crear un puntero para el elemento: hay programas que lo necesitan millones de veces.

    /** Si apunta a un bloque de estructuras que tiene ese elemento, y con él no hay nada prestado que mirar. */
    function hasElement(target, index) {
        if (!isPlain(target) || target.origin.format !== null || !Number.isInteger(index)) { return false; }

        const { id, serial, address, loan, origin: { size, isOwned } } = target;

        return blocks.contains(id, serial, address + index * size) && (!isOwned || (loan === null && loans.areNone()));
    }

    /** `nombre[índice].campo`, o `undefined` si hay que hacerlo en dos pasos. */
    function readElementField(target, index, name) {
        const field = hasElement(target, index) ? findField(target.origin, name) : null;

        return field === null ? undefined : load(target, field.format, target.address + index * target.origin.size + field.offset);
    }

    /**
     * `nombre[índice].campo = valor`
     *
     * @returns {boolean} falso si hay que hacerlo en dos pasos
     */
    function writeElementField(target, index, name, value) {
        const field = hasElement(target, index) ? findField(target.origin, name) : null;

        if (field !== null) { store(target.id, field.type, target.address + index * target.origin.size + field.offset, value); }

        return field !== null;
    }

    /** Los punteros a un campo comparten lo que mide; el resto lo dice su `Field`. */
    const fieldOrigins = new Map();

    function originOfField(type) {
        const known = fieldOrigins.get(type) ?? blocks.originOf(type, null, type.alignment, false, false);

        fieldOrigins.set(type, known);

        return known;
    }

    /** Un puntero a un campo. */
    function pointToField(target, field, name) {
        const { type, offset } = locateField(target, field, name);
        const { id, serial, origin } = target;
        const address = target.address + offset;

        if (origin.isOwned) { rejectLoosePointer(target, name, `Usa «${name}.${field}» directamente`); }

        return new Pointer(id, serial, address, originOfField(type), null, NOBODY, new Field(field, address, origin));
    }

    /** Un puntero a un elemento, que debe existir: el de `nombre[índice]` en `nombre[índice].campo`. */
    function pointTo(target, index, name, label) {
        const address = locate(target, index, name, label);
        const { id, serial, origin, loan } = target;

        loans.requireActive(target, name);

        return new Pointer(id, serial, address, origin.strong, loan);
    }

    /** Lo mismo, si ya se comprobó que existe. */
    const pointFrom = ({ id, serial, address, origin, loan }, index) => new Pointer(id, serial, address + index * origin.size, origin.strong, loan);

    /** Si apunta a un bloque de estructuras: sus elementos no son valores, sino sitios con campos. */
    const pointsToStructure = value => isPointer(value) && value.origin.format === null;

    // --- Propiedad ---------------------------------------------------------------------

    const chooseHow = `«${names.TRANSFER}» pasa la propiedad y «${names.CLONE}» crea otro bloque igual.`;

    /** Alguien guarda un bloque y pasa a ser su dueño. `holder`: la ficha de otro bloque, o una variable. */
    function hold(pointer, holder = VARIABLE) {
        const { id, serial, origin: { isShared } } = pointer;

        if (!blocks.isCurrent(id, serial) || (isShared ? pointer.holder : blocks.holderOf(id)) !== NOBODY) {
            fail(`Este bloque ya tiene un dueño, y no puede tener dos. ${chooseHow}`);
        }
        if (holder !== VARIABLE && !blocks.originAt(holder).isOwned) { rejectManualHolder(); }

        // Sin otros bloques dentro, sólo podría guardarse directamente en sí mismo. Uno compartido sí
        // puede: como en Rust, nunca se queda sin dueños, y lo cuenta el aviso del final.
        for (let outer = isShared ? NOBODY : holder; outer > 0; outer = blocks.owns(id) ? blocks.holderOf(outer) : NOBODY) {
            if (outer === id) { fail("Este bloque quedaría dentro de sí mismo, y nada podría liberarlo."); }
        }
        setHolder(pointer, holder);
    }

    function setHolder(pointer, holder) {
        if (pointer.origin.isShared) { pointer.holder = holder; } else { blocks.setHolder(pointer.id, holder); }
    }

    function rejectManualHolder() {
        fail("Un bloque de la memoria manual no puede ser dueño de otro, porque sólo termina si el programa lo libera. " +
            "Guárdalo en una variable, o en un campo o una posición de un bloque con propiedad.");
    }

    function rejectStoredLoan() {
        fail("Un préstamo sólo se guarda en una variable: en otro sitio podría durar más que el dueño del bloque. " + chooseHow);
    }

    /** Termina un dueño: su bloque se libera, si no se había liberado ni le queda otro. */
    function drop(pointer) {
        if (endingOf(pointer) === null && (!pointer.origin.isShared || leave(pointer))) { releaseAll(pointer.id, Cause.ENDED); }
    }

    function requireOwner(pointer, name) {
        if (!isPointer(pointer)) {
            fail(`«${name}» es ${values.describeKind(pointer)} y no tiene ningún bloque que transferir.`);
        }
        if (isBorrowed(pointer)) { fail(`«${name}» es un préstamo: sólo el dueño del bloque puede pasar la propiedad.`); }
        if (pointer.origin.isWeak) { fail(`«${name}» es una referencia débil, que no tiene la propiedad: se copia con «=».`); }
        if (!pointer.origin.isOwned) {
            fail(`«${name}» apunta a un bloque de la memoria manual, que no tiene dueño: ` +
                `el puntero se copia con «=», y el bloque se libera con «${names.RELEASE}».`);
        }
        requireTarget(pointer, name);

        // Uno compartido no termina al pasar de un dueño a otro.
        const loan = pointer.origin.isShared ? null : loans.findLoan(pointer.id);

        if (loan !== null) { loans.rejectConflict(loan, name, { isPart: loan.id !== pointer.id }); }
    }

    /** `Transferir(nombre)`: la variable deja de servir, y el bloque espera a que alguien lo guarde. */
    function transfer(pointer, name, place) {
        if (pointer == null) { return null; }
        requireOwner(pointer, name);

        return moveOut(pointer, place);
    }

    function moveOut(pointer, place) {
        const { id, serial, address, origin } = pointer;

        setHolder(pointer, NOBODY);
        pointer.detail = new Ending(Cause.MOVED, place);

        return new Pointer(id, serial, address, origin);
    }

    /** Lo mismo, de un sitio de la memoria, que queda en NULO. */
    function takeFrom(target, { isPointer: hasPointer, format }, address, label) {
        if (!hasValue(address)) { rejectEmpty(target, label); }

        const pointer = hasPointer ? loadPointer(target.id, address, null) : bytes.load(format, address);

        if (pointer === null) { return null; }
        requireOwner(pointer, label);
        requireEnding(pointer.id, null);
        // En `x.a.F(Transferir(x.a))`, `x.a` ya se leyó: con la ficha del bloque se sabe que no terminó, sino que salió.
        bytes.storeLink(address, pointer.origin.isShared ? pointer.id : 0, 0);
        blocks.unlink(pointer.id);
        pointer.detail = null;
        setHolder(pointer, NOBODY);

        return pointer;
    }

    /** `Transferir(nombre[índice])`, o `Transferir(*nombre)` si se da `label`. */
    function transferItem(target, index, name, label = `${name}[${index}]`) {
        const address = locate(target, index, name, label);
        const { type, isOwned } = target.origin;

        if (isOwned) { loans.guard(target, true, name); }
        if (type.fields !== null) { rejectWhole(type, label); }

        return takeFrom(target, type, address, label);
    }

    /** `Transferir(nombre.campo)` */
    function transferField(target, field, name) {
        const { type, offset } = locateField(target, field, name);

        if (target.origin.isOwned) { loans.guard(target, true, name); }

        return takeFrom(target, type, target.address + offset, `${name}.${field}`);
    }

    /** Otro bloque con lo mismo. Lo que posee también se clona; tampoco es recursiva. */
    function clone(pointer, place) {
        if (pointer == null) { return null; }
        requireBlock(pointer, names.CLONE);

        if (!pointer.origin.isOwned) {
            fail(`«${names.CLONE}» copia bloques con propiedad, y éste es de la memoria manual. ` +
                `Reserva otro y usa «${names.COPY}».`);
        }
        // Copiarlo es leer también todo lo que posee.
        loans.end(loans.begin(pointer, false, place), place);

        const first = duplicate(pointer.id, place);

        try {
            cloneOwned(pointer.id, first.id, place);
        } catch (error) {
            // Lo que se llegó a copiar no es de nadie.
            releaseAll(first.id, Cause.ENDED);
            throw error;
        }

        return first;
    }

    /** Los bloques que posee un bloque, y los de éstos, en la copia que ya se hizo de él. */
    function cloneOwned(first, copy, place) {
        // Cada bloque que falta por mirar y, detrás, su copia. Se atienden por orden.
        let pending = [first, copy];

        for (let next = 0; next < pending.length; next += 2) {
            const [source, copied] = [pending[next], pending[next + 1]];

            if (blocks.owns(source)) {
                const distance = blocks.addressOf(copied) - blocks.addressOf(source);

                forEachLink(source, (link, address) => {
                    if (isOwnerLink(link)) {
                        const inner = cloneLink(link, place);

                        storePointer(copied, address + distance, inner);
                        if (!inner.origin.isShared) { pending.push(link >>> KIND_BITS, inner.id); }
                    }
                });
            }
            // Lo que ya se copió no se guarda: una lista larga puede tener millones de bloques.
            if (next > 1024 && next * 2 > pending.length) {
                pending = pending.slice(next + 2);
                next = -2;
            }
        }
    }

    /** Lo que se guarda en la copia en lugar de un dueño. */
    function cloneLink(link, place) {
        const pointer = (link & KIND) === APART ? apart[link >>> KIND_BITS] : null;
        const id = link >>> KIND_BITS;
        const origin = pointer === null ? blocks.originAt(id) : pointer.origin;
        const ending = pointer !== null ? endingOf(pointer) : blocks.isAlive(id) ? null : blocks.endingOf(blocks.serialOf(id));

        if (ending !== null) {
            fail(`«${names.CLONE}» copia también lo que posee el bloque, y una parte ya ` +
                `${ending.cause === Cause.LEFT ? `no es suya: la dejó ${describeLeaving(ending)}` : `se liberó ${describeRelease(origin, ending)}`}.`);
        }

        return origin.isShared ? share(id) : duplicate(id, place);
    }

    /** Un bloque nuevo con los mismos bytes. Lo que posee queda en NULO: lo clona quien lo llama. */
    function duplicate(id, place) {
        const { type, alignment, isShared, size } = blocks.originAt(id);
        const count = blocks.countOf(id);
        const next = reserve(type, count, { alignment, isOwned: true, isShared, name: names.CLONE }, place);

        bytes.copy(next.address, blocks.addressOf(id), space.roundUp(count * size), 16);
        if (blocks.points(id)) {
            const distance = next.address - blocks.addressOf(id);

            forEachLink(id, (link, address) => {
                const isOwned = isOwnerLink(link);

                bytes.storeLink(address + distance, isOwned ? 0 : bytes.targetAt(address), isOwned ? 0 : copyLink(next.id, link));
            });
        }

        return next;
    }

    // --- Propiedad compartida ----------------------------------------------------------

    /** Otro dueño del mismo bloque, que todavía no guarda nadie. */
    function share(id) {
        blocks.changeOwners(id, 1);

        return pointToBlock(id);
    }

    /** Un puntero al comienzo de un bloque sin liberar. */
    const pointToBlock = (id, loan = null) => new Pointer(id, blocks.serialOf(id), blocks.addressOf(id), blocks.originAt(id), loan);

    /** Un dueño, un préstamo o una referencia débil de un bloque compartido. */
    function requireShared(pointer, name) {
        requireBlock(pointer, name);

        const { isOwned, isShared } = pointer.origin;

        if (!isShared) {
            fail(`«${name}» necesita un bloque compartido, y éste ${isOwned ? "tiene un solo dueño" : "es de la memoria manual"}. ` +
                `Se reserva con «${names.RESERVE_SHARED}».`);
        }
    }

    /** `ReferenciaDebil(pointer)` */
    function weaken(pointer) {
        requireShared(pointer, names.WEAKEN);

        const { id, serial, address } = pointer;

        return new Pointer(id, serial, address, blocks.originAt(id).weak);
    }

    /** `ContarReferencias(pointer)`. Una referencia débil puede preguntar por un bloque que ya no existe. */
    function countOwners(pointer) {
        if (isPointer(pointer) && pointer.origin.isWeak) { return endingOf(pointer) === null ? blocks.ownersOf(pointer.id) : 0; }
        requireShared(pointer, names.COUNT_OWNERS);

        return blocks.ownersOf(pointer.id);
    }

    /** `EstaVigente(pointer)` */
    function isAlive(pointer) {
        if (pointer == null) { return false; }
        if (!isPointer(pointer) || !pointer.origin.isWeak) {
            fail(`«${names.IS_ALIVE}» necesita una referencia débil, y recibió ${isBorrowed(pointer) ? "un préstamo"
                : isOwner(pointer) ? "un dueño, que siempre tiene su bloque" : values.describeKind(pointer)}.`);
        }

        return endingOf(pointer) === null;
    }

    /**
     * De los bloques sin liberar, los compartidos que se poseen entre sí y lo que sólo cuelga de
     * ellos. Se descartan los que tienen algún dueño que no es otro de esos bloques.
     *
     * @returns {Set<number>} sus fichas
     */
    function findCycles() {
        if (sharedBlocks === 0) { return new Set(); }

        /** Cuántos de los dueños de cada uno son otros bloques. Los de la memoria manual ni poseen ni tienen dueño. */
        const known = new Map();

        blocks.forEach(id => { if (blocks.originAt(id).isOwned) { known.set(id, 0); } });
        for (const id of [...known.keys()]) { forEachOwned(id, inner => { known.set(inner, known.get(inner) + 1); }); }

        const pending = [...known]
            .filter(([id, owners]) => blocks.originAt(id).isShared ? owners < blocks.ownersOf(id) : blocks.holderOf(id) === NOBODY)
            .map(([id]) => id);

        for (const id of pending) {
            if (known.delete(id)) { forEachOwned(id, inner => { pending.push(inner); }); }
        }

        return new Set(known.keys());
    }

    // --- Préstamos ---------------------------------------------------------------------

    /** `Prestar(pointer)` o `PrestarMutable(pointer)`; también de otro préstamo o de lo que posee el bloque. */
    function lend(pointer, isMutable, place) {
        if (pointer == null) { return null; }

        const name = isMutable ? names.LEND_MUTABLE : names.LEND;

        requireBlock(pointer, name);
        if (!pointer.origin.isOwned) {
            fail(`«${name}» necesita un bloque con propiedad, y éste es de la memoria manual: su puntero se copia con «=».`);
        }

        const lent = pointToBlock(pointer.id, loans.begin(pointer, isMutable, place));

        lent.loan.pointer = lent;

        return lent;
    }

    /** El tipo de la estructura a la que apunta, que tiene ese método. */
    function requireMethod(target, method, name) {
        const isInside = isPlain(target) ? blocks.isCurrent(target.id, target.serial) : isStoredOwner(target);

        return isInside && target.origin.type.methods?.has(method) ? target.origin.type : rejectMethod(target, method, name);
    }

    /**
     * `este`: lo que recibe un método de quien lo llama. Un bloque con propiedad sigue siendo de su
     * dueño, y hasta que el método termine nadie se lo puede quitar.
     */
    function receive(pointer, name, place) {
        const { id, serial, address, origin } = pointer;

        if (!origin.isOwned) { return pointer; }

        const received = new Pointer(id, serial, address, blocks.originAt(id), loans.beginMethod(pointer, name, place));

        received.loan.pointer = received;

        return received;
    }

    /** Termina el préstamo que guarda un puntero, si es suyo y sigue activo. */
    function endLoan(pointer) {
        const { loan } = pointer;

        if (loan.pointer === pointer && !loan.isEnded) { loans.end(loan, null); }
    }

    /** El mismo préstamo en manos de otro: quien lo tenía ya no lo termina. */
    function passLoan({ id, serial, address, origin, loan }) {
        loan.pointer = new Pointer(id, serial, address, origin, loan);

        return loan.pointer;
    }

    /** `FinalizarPrestamo(pointer)` */
    function finishLoan(pointer, place) {
        if (pointer == null) { return; }
        if (!isPointer(pointer)) { fail(`«${names.END_LOAN}» necesita un préstamo, y recibió ${values.describeKind(pointer)}.`); }
        if (pointer.loan?.pointer !== pointer) {
            fail(`«${names.END_LOAN}» necesita la variable que guarda el préstamo, como en «${names.END_LOAN}(p)».`);
        }
        loans.requireActive(pointer, null);
        if (pointer.loan.isMethod) { fail(`«${names.END_LOAN}» no termina el uso de un bloque por un método: termina con él.`); }
        loans.end(pointer.loan, place);
    }

    // --- Lo que deja a medias un error ---------------------------------------------------

    /**
     * Cuántos dueños de cada bloque no están guardados en ningún sitio, y qué préstamos tampoco.
     *
     * @param {Pointer[]} held los que guardan las variables y las instrucciones sin terminar
     */
    function findLoose(held) {
        /** Por el número de su reserva: entre dos llamadas, la ficha puede pasar a otro bloque. */
        const owners = new Map();
        const discount = id => { owners.get(blocks.serialOf(id)).count -= 1; };

        blocks.forEach(id => {
            const { isOwned, isShared } = blocks.originAt(id);

            if (isOwned) {
                owners.set(blocks.serialOf(id), { id, count: isShared ? blocks.ownersOf(id) : blocks.holderOf(id) === NOBODY ? 1 : 0 });
            }
        });
        // Uno con un solo dueño ya sabe si está guardado, salvo que lo tenga una instrucción.
        for (const { id } of [...owners.values()]) { forEachOwned(id, inner => { if (blocks.originAt(inner).isShared) { discount(inner); } }); }
        for (const pointer of held) {
            if (isOwner(pointer) && endingOf(pointer) === null && (pointer.origin.isShared || blocks.holderOf(pointer.id) === NOBODY)) {
                discount(pointer.id);
            }
        }

        return { owners, loans: loans.findLoose(new Set(held)) };
    }

    /** Termina lo que no guarda nadie, salvo lo que ya estaba así antes. */
    function endLoose({ owners, loans: started }, before) {
        for (const loan of started) {
            if (!before.loans.includes(loan)) { loans.end(loan, null); }
        }
        for (const [serial, { id, count }] of owners) {
            const extra = count - (before.owners.get(serial)?.count ?? 0);

            if (extra > 0 && (!blocks.originAt(id).isShared || blocks.changeOwners(id, -extra) === 0)) { releaseAll(id, Cause.ENDED); }
        }
    }

    // --- Dos punteros ------------------------------------------------------------------

    /** El mismo sitio del mismo bloque: una estructura y su primer campo empiezan juntos. */
    const isSame = (left, right) => left === right || (areTogether(left, right) && left.address === right.address);

    /** Si apuntan al mismo bloque. El que dejó de ser dueño ya no apunta a ninguno. */
    const areTogether = (left, right) => left === right ||
        (left.id === right.id && left.serial === right.serial && !hasLeft(left) && !hasLeft(right));

    /** Los bytes que hay entre dos punteros del mismo bloque: su signo los ordena. */
    function span(left, right) {
        for (const pointer of [left, right]) { requireTarget(pointer, null); }
        if (!areTogether(left, right)) {
            fail("Los dos punteros son de bloques distintos: sólo se puede medir u ordenar dentro del mismo.");
        }

        return left.address - right.address;
    }

    /** Los elementos que hay entre dos punteros del mismo bloque. */
    function distance(left, right) {
        const difference = span(left, right);

        // Los dos recorren el bloque, o los dos apuntan al mismo campo.
        if ((fieldOf(left) === null) !== (fieldOf(right) === null) || startOf(left) !== startOf(right)) {
            fail("Los dos punteros no recorren los mismos elementos: al menos uno apunta a un campo.");
        }

        return difference / left.origin.size;
    }

    // --- Zonas -------------------------------------------------------------------------

    /** Una parte de un bloque: `count` elementos desde donde apunta. */
    function requireZone(pointer, count, name, isWritten = false) {
        if (!isPointer(pointer)) {
            fail(`«${name}» necesita un puntero, y recibió ${values.describeKind(pointer)}.`);
        }
        if (!Number.isInteger(count) || count < 0) {
            fail(`«${name}» necesita una cantidad entera, desde cero, y recibió ${describeCount(count)}.`);
        }
        requireTarget(pointer, null);
        if (pointer.origin.isOwned) { loans.guard(pointer, isWritten, null); }

        const length = lengthOf(pointer);
        const first = indexOf(pointer);

        if (first + count > length) {
            fail(`«${name}» llegaría al elemento ${first + count - 1} de un bloque que tiene ${countElements(length)}.`);
        }
        // Un recorrido hacia atrás deja el puntero antes del primero.
        if (first < 0 && count > 0) {
            fail(`«${name}» empezaría en el elemento ${first} de un bloque que tiene ${countElements(length)}.`);
        }
    }

    function requireSameType({ origin: { type: left } }, { origin: { type: right } }, name) {
        if (left !== right) {
            fail(`«${name}» necesita dos bloques del mismo tipo, y recibió uno de «${left.name}» y otro de «${right.name}».`);
        }
    }

    /** Con una copia, lo que posee la zona tendría dos dueños. */
    function rejectOwners(pointer, count, name) {
        const { id, address, origin: { type, size } } = pointer;

        if (blocks.owns(id)) {
            for (let element = 0; element < count; element += 1) {
                for (const { name: field, type: { isPointer: hasPointer }, offset } of type.parts) {
                    if (hasPointer && isOwnerLink(linkIn(address + element * size + offset))) {
                        fail(`«${name}» no copia ${field === null ? "" : `el campo «${field}» d`}el elemento ${indexOf(pointer) + element}, ` +
                            `que es dueño de su bloque: tendría dos dueños. ${chooseHow}`);
                    }
                }
            }
        }
    }

    /**
     * Copia elementos, también los que no tienen valor: siguen sin tenerlo.
     *
     * @param {{ allowsOverlap?: boolean, name?: string }} [options]
     */
    function copy(target, source, count, { allowsOverlap = false, name = names.COPY } = {}) {
        requireZone(target, count, name, true);
        requireZone(source, count, name);
        requireSameType(target, source, name);

        const { origin: { size, unit, pointers }, address: start } = target;
        const { address: begin } = source;

        if (!allowsOverlap && areTogether(target, source) && Math.abs(start - begin) < count * size) {
            fail(`«${name}» no puede copiar entre dos zonas que se pisan. «${names.MOVE}» sí puede.`);
        }
        rejectOwners(source, count, name);

        if (pointers.length === 0) { bytes.copy(start, begin, count * size, unit); } else { copyElements(target, source, count); }
    }

    /** Lo mismo, si cada elemento tiene algún puntero. */
    function copyElements({ id, address: start, origin: { type, size } }, { address: begin }, count) {
        // Dentro del mismo bloque, el orden evita leer lo que ya se escribió.
        const isForward = start <= begin;
        const replaced = [];
        const forEachPart = visit => {
            for (let done = 0; done < count; done += 1) {
                const element = (isForward ? done : count - 1 - done) * size;

                for (const { type: part, offset } of type.parts) { visit(part, start + element + offset, begin + element + offset); }
            }
        };

        forEachPart((part, at, from) => { if (!part.isPointer) { bytes.copyBytes(at, from, part.size); } });
        forEachPart((part, at, from) => {
            const isWritten = hasValue(from);

            if (part.isPointer) {
                const previous = linkIn(at);

                requireReplacing(previous);
                bytes.storeLink(at, bytes.targetAt(from), copyLink(id, linkIn(from)));
                if (previous !== 0) { replaced.push(previous); }
            }
            bytes.setValue(at, isWritten);
        });
        replaced.forEach(dropLink);
    }

    function fill(target, value, count) {
        requireZone(target, count, names.FILL, true);

        const { id, address, origin: { type, size } } = target;

        requireSimple(target, names.FILL);
        requireValue(type, value);
        if (isOwner(value)) { fail(`«${names.FILL}» guarda lo mismo en varios elementos, y un bloque sólo tiene un dueño.`); }
        for (let step = 0; step < count; step += 1) { store(id, type, address + step * size, value); }
    }

    /** Un orden entre dos valores del mismo tipo. Dos punteros distintos se ordenan por su dirección. */
    function order(left, right) {
        if (isPointer(left) && isPointer(right)) { return isSame(left, right) ? 0 : left.address < right.address ? -1 : 1; }
        if (left === null || right === null) { return left === right ? 0 : left === null ? -1 : 1; }
        // Un carácter se ordena por su código; así también si ocupa dos posiciones de una cadena.
        const [first, second] = typeof left === "string" ? [left.codePointAt(0), right.codePointAt(0)] : [left, right];

        return first < second ? -1 : first > second ? 1 : 0;
    }

    /** Una parte de un elemento de una zona ya comprobada. */
    function loadPart(pointer, step, { name: field, type: { format }, offset }, name) {
        const value = load(pointer, format, pointer.address + step * pointer.origin.size + offset);

        if (value === undefined) {
            const position = `${indexOf(pointer) + step} de su bloque`;

            fail(`«${name}» llegó a ${field === null ? `un elemento sin valor: el ${position}` : `un campo sin valor: «${field}», del elemento ${position}`}. ` +
                adviseValue(pointer));
        }

        return value;
    }

    /** Las estructuras se comparan campo a campo, sin mirar los bytes que no se usan. */
    function compare(left, right, count) {
        requireZone(left, count, names.COMPARE);
        requireZone(right, count, names.COMPARE);
        requireSameType(left, right, names.COMPARE);

        for (let step = 0; step < count; step += 1) {
            for (const part of left.origin.type.parts) {
                const result = order(loadPart(left, step, part, names.COMPARE), loadPart(right, step, part, names.COMPARE));

                if (result !== 0) { return result; }
            }
        }

        return 0;
    }

    /** El primer elemento con ese valor, o null. */
    function find(source, value, count) {
        requireZone(source, count, names.FIND);

        const { type, isOwned } = source.origin;

        requireSimple(source, names.FIND);
        requireValue(type, value);
        if (isOwned) { rejectLoosePointer(source, null); }
        for (let step = 0; step < count; step += 1) {
            if (order(loadPart(source, step, type.parts[0], names.FIND), value ?? null) === 0) { return move(source, step); }
        }

        return null;
    }

    // --- Lo que se enseña ----------------------------------------------------------------

    /** Lo que se sabe de un bloque en este momento, para el depurador y el aviso del final. */
    function describeBlock(id) {
        const { type, place, isOwned, isShared } = blocks.originAt(id);
        const { readers, writer } = blocks.useOf(id) ?? { readers: 0, writer: null };

        return {
            id, address: blocks.addressOf(id), type, count: blocks.countOf(id), place, isOwned, isShared,
            owners: isShared ? blocks.ownersOf(id) : 0,
            /** Cómo está prestado: «escribir», «leer» o null. */
            lent: writer !== null ? "escribir" : readers > 0 ? "leer" : null,
            // Lo que se ve desde un puntero a su comienzo: ver `describeTarget`.
            start: blocks.addressOf(id), index: 0, field: null
        };
    }

    return {
        reserve,
        release,
        resize,
        move,
        read,
        write,
        readField,
        writeField,
        hasElement,
        readElementField,
        writeElementField,
        pointFrom,
        pointToField,
        pointTo,
        pointsToStructure,
        isOwner,
        isBorrowed,
        lend,
        endLoan,
        passLoan,
        finishLoan,
        moveOut,
        rejectStoredLoan,
        /** Desde dónde sigue prestado un bloque o, si es `isPart`, algo que posee; o null. */
        describeLoan(pointer) {
            const loan = loans.areNone() || endingOf(pointer) !== null ? null : findEndingLoan(pointer.id);

            return loan === null ? null : { place: describePlace(loan.place), isPart: loan.id !== pointer.id, isMethod: loan.isMethod };
        },
        requireMethod,
        receive,
        canLend: loans.canLend,
        /** `Compartir(pointer)` */
        share(pointer) {
            requireShared(pointer, names.SHARE);

            return share(pointer.id);
        },
        weaken,
        countOwners,
        isAlive,
        findCycles,
        findLoose,
        endLoose,
        isShared: ({ origin: { isShared } }) => isShared,
        isManual: value => isPointer(value) && !value.origin.isOwned,
        rejectManualHolder,
        hold,
        drop,
        transfer,
        transferItem,
        transferField,
        clone,
        rejectLoosePointer,
        requireTarget,
        /** Si una variable dejó de tener su bloque con `Transferir`. */
        isMoved: ({ detail }) => detail instanceof Ending && detail.cause === Cause.MOVED,
        isSame,
        areTogether,
        span,
        distance,
        copy,
        fill,
        compare,
        find,
        /** Los bytes que se pidieron para un bloque. */
        sizeOf(pointer, name) {
            requireBlock(pointer, name);

            return blocks.sizeOf(pointer.id);
        },
        /** Dónde se reservó el bloque de un puntero. */
        placeOf: pointer => wholeOf(pointer).place,
        /** Los últimos bloques sin liberar, en el orden en que se reservaron. */
        blocks: (last = blocks.count()) => blocks.findNewest(last).map(describeBlock),
        countBlocks: blocks.count,
        /**
         * Lo que queda sin liberar, sin crear nada por cada bloque: pueden ser millones.
         *
         * @param {(origin: { place: number|null }, size: number, serial: number, id: number) => void} visit
         */
        forEachBlock: visit => { blocks.forEach(id => { visit(blocks.originAt(id), blocks.sizeOf(id), blocks.serialOf(id), id); }); },
        describeEnd,
        /** A qué apunta un puntero que sirve: su bloque y en qué elemento está, o el campo, que se mira como un bloque de un elemento. */
        describeTarget: pointer => ({
            ...describeBlock(pointer.id), type: pointer.origin.type, count: lengthOf(pointer),
            start: startOf(pointer), index: indexOf(pointer), field: fieldOf(pointer)
        }),
        /** Lo que hay en una parte de un elemento de lo que da `describeTarget`, sin comprobar nada; `undefined` si no tiene valor. */
        peek: ({ id, start, type: { size } }, position, { type: { format }, offset }) =>
            load({ id, loan: null }, format, start + position * size + offset),
        /** `inUse` y `peak` cuentan los bytes pedidos, no los que ocupa el redondeo. */
        measure: () => ({ ...space.measure(), inUse, peak }),
        holes: space.holes
    };
}
