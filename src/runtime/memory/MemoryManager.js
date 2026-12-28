/**
 * La memoria de un programa: sus bloques, los punteros a ellos y lo que contienen.
 *
 * Es autocontenida: ver `createMemoryTypes`.
 *
 * Un puntero recuerda su reserva, no sólo una dirección. Por eso se reconoce el que
 * caducó aunque otro bloque ocupe ya el mismo sitio. En los bytes sólo cabe la
 * dirección, así que cada bloque guarda aparte los punteros que contiene.
 *
 * Todo lo que un programa lee o escribe pasa por `locate` o, si es el campo de una
 * estructura, por `locateField`.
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
 *   createLoans: typeof import("./MemoryLoans.js").createMemoryLoans,
 *   describePlace: (place: any) => string,
 *   group: (number: number) => string,
 *   limit?: number
 * }} options
 * `names`: nombres públicos de las funciones, para los mensajes.
 * `group`: un número con sus cifras separadas de tres en tres.
 * `describePlace`: dónde ocurrió algo, como «la línea 4». Recibe lo mismo que
 * `reserve`, `resize` y `release`, que sólo lo guardan.
 */
export function createMemoryManager({ names, values, createSpace, createLoans, describePlace, group, limit = 2 ** 30 }) {
    // Un bit por byte: si ahí empieza un elemento que ya tiene valor.
    const BITS = 8;
    const POINTER_SIZE = 8;
    /** Por qué un puntero dejó de servir. */
    const Cause = Object.freeze({ RELEASED: "released", ENDED: "ended", RESIZED: "resized", MOVED: "moved", LEFT: "left" });
    /** Quién tiene un bloque, si no es otro bloque. */
    const VARIABLE = Object.freeze({ holder: null, isOwned: true, readers: 0, writer: null });
    let view = new DataView(new ArrayBuffer(0));
    let written = new Uint8Array(0);
    let inUse = 0;
    let peak = 0;
    /** Los bloques sin liberar, en el orden en que se reservaron. */
    const live = new Set();

    const space = createSpace({ limit, enlarge });
    const loans = createLoans({ names, fail, describePlace });

    enlarge(space.measure().acquired);

    class Pointer {
        /**
         * `loan`: el préstamo con el que se llega al bloque, o null si es del dueño o de la memoria
         * manual. `isWeak`: es una referencia débil. `holder`: de un dueño de un bloque compartido,
         * quién guarda este puntero; los demás dueños tienen el suyo.
         */
        constructor(block, index, loan = null, isWeak = false) {
            this.block = block;
            this.index = index;
            this.loan = loan;
            this.isWeak = isWeak;
            this.holder = null;
        }

        /** Lo distingue de cualquier otro objeto, también desde otra función autocontenida. */
        get isMemoryPointer() { return true; }

        get address() { return this.block.address + this.index * this.block.type.size; }

        /** Como se escribe en CLRS. */
        toString() {
            const cause = this.block.release?.cause;

            return cause === Cause.MOVED ? "transferido"
                : cause === Cause.LEFT ? "ya no es dueño"
                    : this.loan !== null && this.loan.end !== null ? "préstamo terminado" : `0x${this.address.toString(16)}`;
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
        constructor(whole, position, { name, type, offset }) {
            this.whole = whole;
            this.name = name;
            this.type = type;
            this.count = 1;
            this.isOwned = false;
            this.address = whole.address + position * whole.type.size + offset;
        }

        get release() { return this.whole.release; }

        get place() { return this.whole.place; }
    }

    const isPointer = value => value instanceof Pointer;
    /** El bloque que se reservó, también si se apunta a un campo. */
    const wholeOf = block => block.whole ?? block;
    /** Un puntero que tiene la propiedad de su bloque. */
    const isOwner = value => isPointer(value) && value.block.isOwned && value.loan === null && !value.isWeak;
    /** Un préstamo, o lo que se alcanza con él. */
    const isBorrowed = value => isPointer(value) && value.loan !== null;

    function fail(message) { values.fail(message); }

    /** Un `ArrayBuffer` que crece solo haría mucho más lento cada acceso. */
    function enlarge(capacity) {
        try {
            const bits = new Uint8Array(capacity / BITS);

            bits.set(written);
            view = new DataView(view.buffer.transfer(capacity));
            written = bits;

            return true;
        } catch (error) {
            if (error instanceof RangeError) { return false; }
            throw error;
        }
    }

    // --- Qué salió mal ------------------------------------------------------------

    const countElements = count => count === 1 ? "1 elemento: el 0" : `${count} elementos: del 0 al ${count - 1}`;
    const listNames = items => {
        const quoted = [...items].map(name => `«${name}»`);

        return quoted.length === 1 ? quoted[0] : `${quoted.slice(0, -1).join(", ")} y ${quoted.at(-1)}`;
    };
    const listFields = ({ fields }) => listNames(fields.keys());

    /** El nombre de lo que apunta, si se escribió uno. */
    const subject = name => name === null ? "El puntero" : `«${name}»`;
    /** Cómo se liberó un bloque: lo pidió el programa o se quedó sin dueño. */
    const describeRelease = ({ release: { cause, place }, isShared }) => cause !== Cause.ENDED ? `en ${describePlace(place)}`
        : `solo, cuando su ${isShared ? "último dueño" : "dueño"} terminó o recibió otro valor`;
    /** Cuándo dejó un puntero de ser dueño de un bloque compartido, que puede seguir existiendo. */
    const describeLeaving = ({ place }) => place === null ? "cuando terminó o recibió otro valor" : `en ${describePlace(place)}`;

    const adviseWeak = ({ isWeak }) => isWeak ? ` «${names.IS_ALIVE}» lo dice antes de usar una referencia débil.` : "";

    /** Por qué un puntero ya no sirve. */
    function explainReleased(block, name) {
        const { release, place } = block;

        switch (release.cause) {
            case Cause.RESIZED:
                return `${subject(name)} apunta al bloque de antes de «${names.RESIZE}», en ${describePlace(release.place)}. ` +
                    "Usa el puntero que devolvió esa llamada.";
            case Cause.MOVED:
                return `${subject(name)} ya no tiene su bloque: se transfirió en ${describePlace(release.place)}.`;
            case Cause.LEFT:
                return `${subject(name)} dejó de ser dueño de su bloque ${describeLeaving(release)}.`;
            default:
                return `${subject(name)} apunta a un bloque que se liberó ${describeRelease(block)}. ` +
                    `Se había reservado en ${describePlace(place)}.`;
        }
    }

    /** Lo mismo, para la función que recibió el puntero. */
    function explainReceived(block) {
        const { release, place } = block;

        switch (release.cause) {
            case Cause.RESIZED:
                return `Este bloque es el de antes de «${names.RESIZE}», en ${describePlace(release.place)}. ` +
                    "Usa el puntero que devolvió esa llamada.";
            case Cause.MOVED:
                return `Este bloque se transfirió en ${describePlace(release.place)} y ahora tiene otro dueño.`;
            case Cause.LEFT:
                return `Este puntero dejó de ser dueño de su bloque ${describeLeaving(release)}.`;
            default:
                return `Este bloque ya se liberó ${describeRelease(block)}. Se había reservado en ${describePlace(place)}.`;
        }
    }

    /** Lo mismo en pocas palabras, para el depurador, o null si el puntero sirve. */
    function describeEnd({ block, loan }) {
        if (loan !== null && loan.end !== null) {
            return `préstamo terminado${loan.end.place === null ? "" : ` en ${describePlace(loan.end.place)}`}`;
        }

        switch (block.release?.cause) {
            case undefined:
                return null;
            case Cause.RESIZED:
                return `bloque anterior a «${names.RESIZE}», en ${describePlace(block.release.place)}`;
            case Cause.MOVED:
                return `transferido en ${describePlace(block.release.place)}`;
            case Cause.LEFT:
                return `dejó de ser dueño ${describeLeaving(block.release)}`;
            default:
                return `liberado ${describeRelease(block)}`;
        }
    }

    function rejectFull(bytes, name) {
        fail(`No hay memoria para los ${group(bytes)} bytes que pide «${name}»: ` +
            `el programa ya usa ${group(inUse)}, y puede llegar a ${group(limit)}.`);
    }

    /**
     * Un bloque con propiedad se libera solo, y un puntero suelto a un elemento se quedaría
     * apuntando a él.
     *
     * @param {any} pointer
     * @param {string|null} name la variable, si se sabe
     * @param {string} [instead] lo que se puede escribir en su lugar
     */
    function rejectLoosePointer(pointer, name, instead = `Usa sus índices, como en «${name ?? "datos"}[1]»`) {
        fail(`${name === null ? "Un bloque con propiedad" : `«${name}» ${isBorrowed(pointer) ? "es un préstamo" : pointer.isWeak ? "es una referencia débil" : "tiene la propiedad de su bloque"}, y`} ` +
            `no da punteros a sus elementos, que podrían usarse después de liberarlo. ${instead}.`);
    }

    /** El bloque al que apunta una variable del programa, sin liberar. */
    function requireTarget(target, name) {
        if (target == null) {
            fail(`«${name}» vale NULO y no apunta a nada. Antes hay que reservar un bloque, o crear un arreglo con «[]».`);
        }
        loans.requireActive(target, name);
        if (target.block.release !== null) {
            fail(explainReleased(target.block, name) + adviseWeak(target));
        }

        return target.block;
    }

    function rejectAccess(target, index, name, label) {
        const block = requireTarget(target, name);

        if (!Number.isInteger(index)) {
            fail(typeof index === "number"
                ? `El índice de «${name}» debe ser un número entero, y es ${values.write(index)}.`
                : values.explainIndex(name, index));
        }

        if (target.index === 0) {
            fail(block.whole === null
                ? `El índice ${index} está fuera del bloque «${name}», que tiene ${countElements(block.count)}.`
                : `«${name}» apunta sólo al campo «${block.name}»: no llega a los demás.`);
        }
        rejectOutside(target, name, label ?? `${name}[${index}]`);
    }

    /** Un puntero que no está en ningún elemento de su bloque. */
    function rejectOutside({ block, index }, name, label) {
        fail(block.whole === null
            ? `«${label}» está fuera del bloque, que tiene ${countElements(block.count)}. ` +
                `«${name}» apunta ${index === block.count ? "justo después del último" : `a su elemento ${index}`}.`
            : `«${label}» está fuera del campo «${block.name}». «${name}» apunta justo después de él.`);
    }

    /** Un elemento de un bloque de estructuras no es un valor que quepa en una variable. */
    function rejectWhole(type, label) {
        // El campo de `*p` es `p.campo`, y el de `**q`, `(*q).campo`.
        const owner = label.replace(/^\*(\*.*)$/u, "($1)").replace(/^\*/u, "");

        fail(`«${label}» es una estructura «${type.name}» entera. Se usa campo a campo, como en «${owner}.${type.parts[0].name}», ` +
            `y se copia con «${names.COPY}».`);
    }

    /** `owner`: lo que va antes del punto, como se escribió; puede ser `(*p)`. */
    function rejectField(target, field, owner) {
        const name = owner.replace(/^\((.*)\)$/u, "$1");

        if (target == null) {
            fail(`«${name}» vale NULO: no apunta a ninguna estructura, y no tiene el campo «${field}».`);
        }
        if (!isPointer(target)) {
            fail(`«${name}» es ${values.describeKind(target)} y no tiene campos: sólo los tiene un puntero a una estructura.`);
        }

        const { type } = requireTarget(target, name);

        if (type.isPointer) {
            fail(`«${name}» apunta a un puntero, no a una estructura. El campo de aquello a lo que lleva es «(*${owner}).${field}».`);
        }
        if (type.fields === null) {
            fail(`«${name}» apunta a un elemento de «${type.name}», que no tiene campos.`);
        }
        if (!type.fields.has(field)) {
            fail(`«${name}» apunta a una estructura «${type.name}», que no tiene el campo «${field}». Tiene ${listFields(type)}.`);
        }

        rejectOutside(target, name, `${owner}.${field}`);
    }

    /** `owner`: lo que va antes del punto, como en `rejectField`. */
    function rejectMethod(target, method, owner) {
        const name = owner.replace(/^\((.*)\)$/u, "$1");

        if (target == null) {
            fail(`«${name}» vale NULO: no apunta a ninguna estructura, y no se puede llamar a «${method}».`);
        }
        if (!isPointer(target)) {
            fail(`«${name}» es ${values.describeKind(target)} y no tiene métodos: sólo los tiene un puntero a una estructura.`);
        }

        const { type } = requireTarget(target, name);

        if (type.isPointer) {
            fail(`«${name}» apunta a un puntero, no a una estructura. El método de aquello a lo que lleva es «(*${owner}).${method}()».`);
        }
        if (type.fields === null) {
            fail(`«${name}» apunta a un elemento de «${type.name}», que no tiene métodos.`);
        }
        if (!type.methods.has(method)) {
            fail(`«${name}» apunta a una estructura «${type.name}», que no tiene el método «${method}». ` +
                (type.methods.size === 0 ? "No tiene ninguno." : `Tiene ${listNames(type.methods.keys())}.`));
        }

        rejectOutside(target, name, `${owner}.${method}()`);
    }

    /** Buscar o rellenar con un valor no tiene sentido si cada elemento tiene varios. */
    function requireSimple({ type }, name) {
        if (type.fields !== null) {
            fail(`«${name}» trabaja con un solo valor, y cada «${type.name}» tiene ${listFields(type)}. ` +
                "Recorre el bloque y usa el campo que necesites.");
        }
    }

    function requireCount(count, name) {
        if (!Number.isInteger(count) || count < 1) {
            fail(`«${name}» necesita una cantidad entera mayor que cero, y recibió ` +
                `${typeof count === "number" ? values.write(count) : values.describeKind(count)}.`);
        }
    }

    /** El bloque de un puntero a su comienzo, sin liberar. */
    function requireBlock(pointer, name) {
        if (!isPointer(pointer)) {
            fail(`«${name}» necesita un puntero, y recibió ${values.describeKind(pointer)}.`);
        }

        const { block, index } = pointer;

        loans.requireActive(pointer, null);
        if (block.release !== null) { fail(explainReceived(block) + adviseWeak(pointer)); }
        if (block.whole !== null) {
            fail(`«${name}» necesita el comienzo del bloque, y recibió un puntero a su campo «${block.name}».`);
        }
        if (index !== 0) {
            fail(`«${name}» necesita el comienzo del bloque, y recibió un puntero a su elemento ${index}.`);
        }

        return block;
    }

    // --- Bloques --------------------------------------------------------------------

    /**
     * `whole`: el bloque que se reservó, si éste es sólo un campo suyo. `pointers`: los que
     * contiene, por su posición, y `mayOwn`, si alguno fue dueño de otro bloque. `holder`: de
     * uno con un solo dueño, quién lo tiene, o null mientras nadie lo guarda. `owners`: cuántos
     * tiene uno compartido, que no está dentro de ninguno. `readers`, `writer` y `methods`: sus
     * préstamos activos y cuántos métodos suyos están en marcha; ver `createMemoryLoans`.
     */
    const describeBlock = ({ address, size, type, count, alignment, place, isOwned, isShared = false }, release = null) => ({
        address, size, type, count, alignment, place, release, pointers: null, whole: null, isOwned, holder: null, mayOwn: false,
        readers: 0, writer: null, methods: 0, isShared, owners: isShared ? 1 : 0
    });

    function addBlock(options) {
        const block = describeBlock(options);

        live.add(block);
        inUse += block.count * block.type.size;
        peak = Math.max(peak, inUse);

        return block;
    }

    function endBlock(block, cause, place) {
        block.release = { cause, place };
        block.pointers = null;
        live.delete(block);
        inUse -= block.count * block.type.size;
    }

    /** Los punteros de un bloque que son dueños de otro, con su posición. */
    function forEachOwner({ pointers, mayOwn }, visit) {
        if (mayOwn) {
            pointers.forEach((pointer, slot) => { if (isOwner(pointer)) { visit(pointer, slot); } });
        }
    }

    /** Libera un bloque y todo lo que posee. No es recursiva: una lista larga agotaría la pila. */
    function releaseAll(first, cause, place = null) {
        const pending = [first];

        // La lista crece mientras se recorre.
        for (const block of pending) {
            forEachOwner(block, pointer => {
                const { block: inner } = pointer;

                if (inner.release === null && (!inner.isShared || leave(pointer))) { pending.push(inner); }
            });
            endBlock(block, cause, place);
            space.release(block.address, block.size);
        }
    }

    /**
     * Un puntero deja de ser dueño de un bloque compartido.
     *
     * @returns {boolean} si era el último
     */
    function leave(pointer, place = null) {
        const { block } = pointer;

        pointer.block = describeBlock(block, { cause: Cause.LEFT, place });
        block.owners -= 1;

        return block.owners === 0;
    }

    /** Marca unos bytes como escritos o sin escribir. Empiezan y terminan en un múltiplo de 8. */
    const mark = (address, size, isWritten) => {
        written.fill(isWritten ? 255 : 0, address / BITS, (address + size) / BITS);
    };

    /**
     * @param {import("../../language/MemoryTypes.js").MemoryType} type
     * @param {number} count
     * @param {{
     *   place?: any, isZeroed?: boolean, alignment?: number, isOwned?: boolean, isShared?: boolean, name?: string
     * }} [options]
     * `isOwned`: con propiedad. `isShared`: además, puede tener varios dueños. `name`: la función que lo pide, para los mensajes.
     * @returns {Pointer|null} null si no hay memoria; con propiedad, es un error
     */
    function reserve(type, count, { place = null, isZeroed = false, alignment = 16, isShared = false, isOwned = isShared, name = names.RESERVE } = {}) {
        requireCount(count, name);
        if (!Number.isInteger(alignment) || alignment < 1 || !Number.isInteger(Math.log2(alignment))) {
            fail(`La alineación debe ser una potencia de dos, como 16 o 64, y es ${values.write(alignment)}.`);
        }

        const size = space.roundUp(count * type.size);
        // Un bloque ya empieza en un múltiplo de 16.
        const multiple = Math.max(16, alignment);
        const address = size > limit ? null : space.reserve(size, multiple);

        if (address === null) { return isOwned ? rejectFull(count * type.size, name) : null; }

        // Lo que hubiera ahí sigue en los bytes, como en C, pero no se puede leer.
        mark(address, size, isZeroed);
        if (isZeroed) { new Uint8Array(view.buffer, address, size).fill(0); }

        const block = addBlock({ address, size, type, count, alignment: multiple, place, isOwned, isShared });

        if (isZeroed) { clearRest(block); }

        return new Pointer(block, 0);
    }

    function release(pointer, { place = null, name = names.RELEASE } = {}) {
        if (pointer != null) {
            const block = requireWholeBlock(pointer, name);

            if (!block.isShared || leave(pointer, place)) { releaseAll(block, Cause.RELEASED, place); }
        }
    }

    /** El bloque que una función va a terminar: con propiedad, sólo puede su dueño y sin nada prestado. */
    function requireWholeBlock(pointer, name) {
        const block = requireBlock(pointer, name);

        if (isBorrowed(pointer)) {
            fail(`«${name}» necesita el dueño del bloque, y recibió un préstamo.` +
                (name === names.RELEASE && !pointer.loan.isMethod ? ` «${names.END_LOAN}» lo termina sin liberar el bloque.` : ""));
        }
        if (pointer.isWeak) { fail(`«${name}» necesita un dueño del bloque, y recibió una referencia débil.`); }
        if (block.isShared) {
            // Lo que cambia es el sitio que lo guarda: el bloque puede tener otros dueños.
            if (pointer.holder !== null) { loans.guard({ block: pointer.holder, loan: null }, true, null); }
        } else if (block.isOwned) {
            loans.guard(pointer, true, null);
        }
        requireEnding(pointer, null);

        return block;
    }

    /** Un dueño no puede terminar si con él se liberaría algo prestado. */
    function requireEnding(pointer, name) {
        const loan = findEndingLoan(pointer);

        if (loan !== null) { loans.rejectConflict(loan, name, { isPart: loan.block !== pointer.block }); }
    }

    /** Un préstamo que impide que termine un dueño, o null. */
    function findEndingLoan({ block }) {
        return !block.isOwned || (block.isShared && block.owners > 1) ? null
            : loans.findLoan(block) ?? (block.mayOwn && loans.hasShared() ? findDoomedLoan(block) : null);
    }

    /** Lo mismo entre los bloques compartidos que se quedarían sin dueños, a cualquier profundidad. */
    function findDoomedLoan(first) {
        const remaining = new Map();
        const pending = [first];

        for (const block of pending) {
            const loan = loans.findDirect(block);

            if (loan !== null) { return loan; }
            forEachOwner(block, ({ block: inner }) => {
                if (inner.release !== null) { return; }
                if (inner.isShared) { remaining.set(inner, (remaining.get(inner) ?? inner.owners) - 1); }
                if (!inner.isShared || remaining.get(inner) === 0) { pending.push(inner); }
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
    function resize(pointer, count, { place = null, name = names.RESIZE } = {}) {
        const block = requireWholeBlock(pointer, name);

        if (block.isShared) { fail(`«${name}» no cambia un bloque compartido, porque sus otros dueños se quedarían con el anterior.`); }
        requireCount(count, name);

        const { type, alignment, isOwned, pointers, mayOwn } = block;
        const size = space.roundUp(count * type.size);
        const kept = Math.min(size, block.size);
        const stays = size <= limit && space.resize(block.address, block.size, size);
        const address = stays ? block.address : size > limit ? null : space.reserve(size, alignment);

        if (address === null) { return isOwned ? rejectFull(count * type.size, name) : null; }

        // Al mudarse, el bloque viejo y el nuevo existen a la vez, y cuenta para el máximo.
        if (stays) { endBlock(block, Cause.RESIZED, place); }

        const next = addBlock({ address, size, type, count, alignment, place, isOwned });

        if (!stays) {
            new Uint8Array(view.buffer).copyWithin(address, block.address, block.address + kept);
            written.copyWithin(address / BITS, block.address / BITS, (block.address + kept) / BITS);
            endBlock(block, Cause.RESIZED, place);
            space.release(block.address, block.size);
        }
        mark(address + kept, size - kept, false);
        clearRest(next);
        inherit(next, { pointers, mayOwn });

        return new Pointer(next, 0);
    }

    /** Los punteros de un bloque pasan al que ocupa su lugar. Lo que poseían los que ya no caben se libera. */
    function inherit(next, { pointers, mayOwn }) {
        const end = next.count * next.type.size;

        next.pointers = pointers;
        next.mayOwn = mayOwn;
        forEachOwner(next, (pointer, slot) => {
            if (slot * POINTER_SIZE < end) {
                setHolder(pointer, next);
            } else {
                next.pointers[slot] = null;
                drop(pointer);
            }
        });
    }

    /** El redondeo a 16 deja bytes tras el último elemento, que no tienen valor. */
    function clearRest({ address, size, type, count }) {
        for (let at = address + count * type.size; at < address + size; at += 1) {
            written[at >> 3] &= ~(1 << (at & 7));
        }
    }

    // --- Lectura y escritura ----------------------------------------------------------

    /** El elemento `index` contado desde el puntero: su posición en el bloque. `label`: ver `read`. */
    function locate(target, index, name, label) {
        if (isPointer(target)) {
            const position = target.index + index;
            const { block } = target;

            if (block.release === null && Number.isInteger(index) && position >= 0 && position < block.count) {
                return position;
            }
        }

        return rejectAccess(target, index, name, label);
    }

    /**
     * El puntero que resulta de avanzar o retroceder. Como en C, puede quedar justo
     * después del último elemento, aunque ahí no se lea nada.
     *
     * @param {string|null} [name] la variable que lo guarda, si se sabe
     * @param {{ isLoop?: boolean }} [options]
     * `isLoop`: lo avanza un `para`, que siempre da un paso más allá de su límite. Ese puntero
     * no llega a usarse, y si se usa es un error.
     */
    function move(target, count, name = null, { isLoop = false } = {}) {
        const block = requireTarget(target, name);
        const index = target.index + count;

        if (!Number.isInteger(count)) {
            fail("Un puntero avanza un número entero de elementos, y recibió " +
                `${typeof count === "number" ? values.write(count) : values.describeKind(count)}.`);
        }
        if (block.isOwned) { rejectLoosePointer(target, name, name === null ? undefined : `Usa sus índices, como en «${name}[${index}]»`); }
        if (!isLoop && (index < 0 || index > block.count) && block.whole !== null) {
            fail(`El puntero apunta sólo al campo «${block.name}»: no llega a los demás.`);
        }
        if (!isLoop && (index < 0 || index > block.count)) {
            fail(`El puntero quedaría en el elemento ${index} de un bloque que tiene ${countElements(block.count)}. ` +
                "Sólo puede llegar hasta justo después del último.");
        }

        return new Pointer(block, index);
    }

    /**
     * `nombre[índice]`, o `*nombre` si se da `label`: cómo se escribió, para los mensajes.
     *
     * @param {string} name
     * @param {string} [label]
     */
    function read(target, index, name, label) {
        const position = locate(target, index, name, label);
        const { block } = target;
        const { type } = block;
        const address = block.address + position * type.size;

        if (block.isOwned) { loans.guard(target, false, name); }
        if (type.fields !== null) { rejectWhole(type, label ?? `${name}[${index}]`); }
        if (!hasValue(address)) { rejectEmpty(block, label ?? `${name}[${index}]`); }

        return borrow(target, load(block, type, address));
    }

    /**
     * Lo que se alcanza con un préstamo llega prestado: ni se puede guardar ni permite más que él.
     * Uno compartido lleva sus propios préstamos, y no depende del que lo contiene.
     */
    const borrow = (target, value) => target.loan !== null && isOwner(value) && !value.block.isShared
        ? new Pointer(value.block, 0, target.loan)
        : value;

    function rejectEmpty(block, label, detail = "") {
        fail(`«${label}» no tiene ningún valor todavía.${detail} ${adviseValue(block)}`);
    }

    /** Qué hacer con lo que no tiene valor. Con propiedad no hay una reserva que lo ponga. */
    const adviseValue = block => wholeOf(block).isOwned
        ? "Asígnale uno antes de leerlo."
        : `«${names.RESERVE_ZEROED}» da un bloque lleno de ceros.`;

    const hasValue = address => (written[address >> 3] & (1 << (address & 7))) !== 0;

    /** Lo que hay en una dirección que tiene valor. */
    function load(block, type, address) {
        if (!type.isPointer) { return type.read(view, address); }

        const whole = wholeOf(block);

        return whole.pointers?.[slotOf(whole, address)] ?? null;
    }

    /** Qué posición ocupa un puntero entre los que caben en su bloque. */
    const slotOf = (whole, address) => (address - whole.address) / POINTER_SIZE;

    /** `nombre[índice] = valor`, o `*nombre = valor` */
    function write(target, index, value, name, label) {
        const position = locate(target, index, name, label);
        const { block } = target;
        const { type } = block;

        if (block.isOwned) { loans.guard(target, true, name); }
        if (type.fields !== null) { rejectWhole(type, label ?? `${name}[${index}]`); }
        requireValue(type, value);
        store(block, type, block.address + position * type.size, value);
    }

    function requireValue(type, value) {
        const problem = type.explain(value);

        if (problem !== null) { fail(problem); }
    }

    /** Guarda un valor que ya se comprobó. Si ahí había un dueño, lo que poseía se libera. */
    function store(block, type, address, value) {
        const replaced = type.isPointer ? recordPointer(block, address, value) : null;

        type.write(view, address, type.isPointer ? value?.address ?? 0 : value);
        written[address >> 3] |= 1 << (address & 7);
        if (replaced !== null) { drop(replaced); }
    }

    /**
     * A qué reserva pertenece el puntero de una dirección.
     *
     * @returns {Pointer|null} el dueño que había ahí y ya no está en ningún sitio
     */
    function recordPointer(block, address, value) {
        const whole = wholeOf(block);
        const slot = slotOf(whole, address);
        const previous = whole.pointers?.[slot];

        if (isBorrowed(value)) { rejectStoredLoan(); }
        if (isOwner(previous)) { requireEnding(previous, null); }
        if (isOwner(value)) {
            hold(value, whole);
            whole.mayOwn = true;
        }
        whole.pointers ??= [];
        whole.pointers[slot] = value ?? null;

        return isOwner(previous) ? previous : null;
    }

    // --- Campos --------------------------------------------------------------------------

    /** Dónde está un campo dentro de la estructura a la que apunta un puntero. */
    function locateField(target, field, name) {
        if (isPointer(target)) {
            const { block, index } = target;
            const part = block.type.fields?.get(field);

            if (part !== undefined && block.release === null && index >= 0 && index < block.count) {
                return part;
            }
        }

        return rejectField(target, field, name);
    }

    const fieldAddress = ({ block, index }, { offset }) => block.address + index * block.type.size + offset;

    /** `nombre.campo` */
    function readField(target, field, name) {
        const part = locateField(target, field, name);
        const address = fieldAddress(target, part);

        if (target.block.isOwned) { loans.guard(target, false, name); }
        if (!hasValue(address)) {
            rejectEmpty(target.block, `${name}.${field}`, target.block.count === 1 ? "" : ` Es del elemento ${target.index} de su bloque.`);
        }

        return borrow(target, load(target.block, part.type, address));
    }

    /** `nombre.campo = valor` */
    function writeField(target, field, value, name) {
        const part = locateField(target, field, name);

        if (target.block.isOwned) { loans.guard(target, true, name); }
        requireValue(part.type, value);
        store(target.block, part.type, fieldAddress(target, part), value);
    }

    /** Un puntero a un campo. */
    function pointToField(target, field, name) {
        const part = locateField(target, field, name);

        if (target.block.isOwned) { rejectLoosePointer(target, name, `Usa «${name}.${field}» directamente`); }

        return new Pointer(new Field(target.block, target.index, part), 0);
    }

    /** Un puntero a un elemento, que debe existir: el de `nombre[índice]` en `nombre[índice].campo`. */
    function pointTo(target, index, name, label) {
        const position = locate(target, index, name, label);

        loans.requireActive(target, name);

        return new Pointer(target.block, position, target.loan);
    }

    /** Si apunta a un bloque de estructuras: sus elementos no son valores, sino sitios con campos. */
    const pointsToStructure = value => isPointer(value) && value.block.type.fields !== null;

    // --- Propiedad ---------------------------------------------------------------------

    const chooseHow = `«${names.TRANSFER}» pasa la propiedad y «${names.CLONE}» crea otro bloque igual.`;

    /** Alguien guarda un bloque y pasa a ser su dueño. `holder`: ver `describeBlock`. */
    function hold(pointer, holder = VARIABLE) {
        const { block } = pointer;

        if ((block.isShared ? pointer : block).holder !== null) { fail(`Este bloque ya tiene un dueño, y no puede tener dos. ${chooseHow}`); }
        if (!holder.isOwned) { rejectManualHolder(); }

        // Sin otros bloques dentro, sólo podría guardarse directamente en sí mismo. Uno compartido sí
        // puede: como en Rust, nunca se queda sin dueños, y lo cuenta el aviso del final.
        for (let outer = block.isShared ? null : holder; outer !== null; outer = block.mayOwn ? outer.holder : null) {
            if (outer === block) { fail("Este bloque quedaría dentro de sí mismo, y nada podría liberarlo."); }
        }
        setHolder(pointer, holder);
    }

    function setHolder(pointer, holder) {
        if (pointer.block.isShared) { pointer.holder = holder; } else { pointer.block.holder = holder; }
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
        const { block } = pointer;

        if (block.release === null && (!block.isShared || leave(pointer))) { releaseAll(block, Cause.ENDED); }
    }

    function requireOwner(pointer, name) {
        if (!isPointer(pointer)) {
            fail(`«${name}» es ${values.describeKind(pointer)} y no tiene ningún bloque que transferir.`);
        }
        if (isBorrowed(pointer)) { fail(`«${name}» es un préstamo: sólo el dueño del bloque puede pasar la propiedad.`); }
        if (pointer.isWeak) { fail(`«${name}» es una referencia débil, que no tiene la propiedad: se copia con «=».`); }
        if (!pointer.block.isOwned) {
            fail(`«${name}» apunta a un bloque de la memoria manual, que no tiene dueño: ` +
                `el puntero se copia con «=», y el bloque se libera con «${names.RELEASE}».`);
        }
        requireTarget(pointer, name);

        const { block } = pointer;
        // Uno compartido no termina al pasar de un dueño a otro.
        const loan = block.isShared ? null : loans.findLoan(block);

        if (loan !== null) { loans.rejectConflict(loan, name, { isPart: loan.block !== block }); }
    }

    /** `Transferir(nombre)`: la variable deja de servir, y el bloque espera a que alguien lo guarde. */
    function transfer(pointer, name, place) {
        if (pointer == null) { return null; }
        requireOwner(pointer, name);

        return moveOut(pointer, place);
    }

    function moveOut(pointer, place) {
        const { block } = pointer;

        setHolder(pointer, null);
        pointer.block = describeBlock(block, { cause: Cause.MOVED, place });

        return new Pointer(block, 0);
    }

    /** Lo mismo, de un sitio de la memoria, que queda en NULO. */
    function takeFrom(block, type, address, label) {
        if (!hasValue(address)) { rejectEmpty(block, label); }

        const pointer = load(block, type, address);

        if (pointer === null) { return null; }
        requireOwner(pointer, label);
        recordPointer(block, address, null);
        type.write(view, address, 0);
        setHolder(pointer, null);

        return pointer;
    }

    /** `Transferir(nombre[índice])`, o `Transferir(*nombre)` si se da `label`. */
    function transferItem(target, index, name, label = `${name}[${index}]`) {
        const position = locate(target, index, name, label);
        const { block } = target;
        const { type } = block;

        if (block.isOwned) { loans.guard(target, true, name); }
        if (type.fields !== null) { rejectWhole(type, label); }

        return takeFrom(block, type, block.address + position * type.size, label);
    }

    /** `Transferir(nombre.campo)` */
    function transferField(target, field, name) {
        const part = locateField(target, field, name);

        if (target.block.isOwned) { loans.guard(target, true, name); }

        return takeFrom(target.block, part.type, fieldAddress(target, part), `${name}.${field}`);
    }

    /** Otro bloque con lo mismo. Lo que posee también se clona; tampoco es recursiva. */
    function clone(pointer, place) {
        if (pointer == null) { return null; }

        const block = requireBlock(pointer, names.CLONE);

        if (!block.isOwned) {
            fail(`«${names.CLONE}» copia bloques con propiedad, y éste es de la memoria manual. ` +
                `Reserva otro y usa «${names.COPY}».`);
        }
        // Copiarlo es leer también todo lo que posee.
        loans.end(loans.begin(pointer, false, place), place);

        const first = duplicate(block, place);

        try {
            cloneOwned(block, first, place);
        } catch (error) {
            // Lo que se llegó a copiar no es de nadie.
            releaseAll(first, Cause.ENDED);
            throw error;
        }

        return new Pointer(first, 0);
    }

    /** Los bloques que posee un bloque, y los de éstos, en la copia que ya se hizo de él. */
    function cloneOwned(block, copy, place) {
        const pending = [[block, copy]];

        for (const [source, copied] of pending) {
            const { type } = source.type.parts.find(part => part.type.isPointer) ?? {};

            source.pointers?.forEach((inner, slot) => {
                const address = copied.address + slot * POINTER_SIZE;

                if (!isOwner(inner)) {
                    recordPointer(copied, address, inner);
                } else if (inner.block.release !== null) {
                    fail(`«${names.CLONE}» copia también lo que posee el bloque, y una parte ya ` +
                        `${inner.block.release.cause === Cause.LEFT ? `no es suya: la dejó ${describeLeaving(inner.block.release)}` : `se liberó ${describeRelease(inner.block)}`}.`);
                } else if (inner.block.isShared) {
                    store(copied, type, address, share(inner));
                } else {
                    const next = duplicate(inner.block, place);

                    store(copied, type, address, new Pointer(next, 0));
                    pending.push([inner.block, next]);
                }
            });
        }
    }

    /** Un bloque nuevo con los mismos bytes. */
    function duplicate({ address, size, type, count, alignment, isShared }, place) {
        const { block } = reserve(type, count, { place, alignment, isOwned: true, isShared, name: names.CLONE });

        new Uint8Array(view.buffer).copyWithin(block.address, address, address + size);
        written.copyWithin(block.address / BITS, address / BITS, (address + size) / BITS);

        return block;
    }

    // --- Propiedad compartida ----------------------------------------------------------

    /** Otro dueño del mismo bloque, que todavía no guarda nadie. */
    function share({ block }) {
        block.owners += 1;

        return new Pointer(block, 0);
    }

    /** El bloque compartido al que llega un dueño, un préstamo o una referencia débil. */
    function requireShared(pointer, name) {
        const block = requireBlock(pointer, name);

        if (!block.isShared) {
            fail(`«${name}» necesita un bloque compartido, y éste ${block.isOwned ? "tiene un solo dueño" : "es de la memoria manual"}. ` +
                `Se reserva con «${names.RESERVE_SHARED}».`);
        }

        return block;
    }

    /** `ReferenciaDebil(pointer)` */
    const weaken = pointer => new Pointer(requireShared(pointer, names.WEAKEN), 0, null, true);

    /** `ContarReferencias(pointer)`. Una referencia débil puede preguntar por un bloque que ya no existe. */
    const countOwners = pointer => isPointer(pointer) && pointer.isWeak ? pointer.block.owners : requireShared(pointer, names.COUNT_OWNERS).owners;

    /** `EstaVigente(pointer)` */
    function isAlive(pointer) {
        if (pointer == null) { return false; }
        if (!isPointer(pointer) || !pointer.isWeak) {
            fail(`«${names.IS_ALIVE}» necesita una referencia débil, y recibió ${isBorrowed(pointer) ? "un préstamo"
                : isOwner(pointer) ? "un dueño, que siempre tiene su bloque" : values.describeKind(pointer)}.`);
        }

        return pointer.block.release === null;
    }

    /**
     * De los bloques sin liberar, los compartidos que se poseen entre sí y lo que sólo cuelga de
     * ellos. Se descartan los que tienen algún dueño que no es otro de esos bloques.
     */
    function findCycles() {
        const known = new Map([...live].map(block => [block, 0]));

        for (const block of live) {
            forEachOwner(block, ({ block: inner }) => { if (inner.release === null) { known.set(inner, known.get(inner) + 1); } });
        }

        const pending = [...known].filter(([block, owners]) => block.isShared ? owners < block.owners : block.holder === null).map(([block]) => block);

        for (const block of pending) {
            if (known.delete(block)) { forEachOwner(block, pointer => { pending.push(pointer.block); }); }
        }

        return new Set(known.keys());
    }

    // --- Préstamos ---------------------------------------------------------------------

    /** `Prestar(pointer)` o `PrestarMutable(pointer)`; también de otro préstamo o de lo que posee el bloque. */
    function lend(pointer, isMutable, place) {
        if (pointer == null) { return null; }

        const name = isMutable ? names.LEND_MUTABLE : names.LEND;
        const block = requireBlock(pointer, name);

        if (!block.isOwned) {
            fail(`«${name}» necesita un bloque con propiedad, y éste es de la memoria manual: su puntero se copia con «=».`);
        }

        const lent = new Pointer(block, 0, loans.begin(pointer, isMutable, place));

        lent.loan.pointer = lent;

        return lent;
    }

    /** El tipo de la estructura a la que apunta, que tiene ese método. */
    function requireMethod(target, method, name) {
        if (isPointer(target)) {
            const { block, index } = target;

            if (block.type.methods?.has(method) && block.release === null && index >= 0 && index < block.count) { return block.type; }
        }

        return rejectMethod(target, method, name);
    }

    /**
     * `este`: lo que recibe un método de quien lo llama. Un bloque con propiedad sigue siendo de su
     * dueño, y hasta que el método termine nadie se lo puede quitar.
     */
    function receive(pointer, name, place) {
        const { block, index } = pointer;

        if (!block.isOwned) { return pointer; }

        const received = new Pointer(block, index, loans.beginMethod(pointer, name, place));

        received.loan.pointer = received;

        return received;
    }

    /** Termina el préstamo que guarda un puntero, si es suyo y sigue activo. */
    function endLoan(pointer) {
        const { loan } = pointer;

        if (loan.pointer === pointer && loan.end === null) { loans.end(loan, null); }
    }

    /** El mismo préstamo en manos de otro: quien lo tenía ya no lo termina. */
    function passLoan({ block, loan }) {
        loan.pointer = new Pointer(block, 0, loan);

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
        const owners = new Map();
        const discount = pointer => {
            const { block } = pointer;

            // Uno con un solo dueño ya sabe si está guardado, salvo que lo tenga una instrucción.
            if (isOwner(pointer) && block.release === null && (block.isShared || block.holder === null)) { owners.set(block, owners.get(block) - 1); }
        };

        for (const block of live) {
            if (block.isOwned) { owners.set(block, block.isShared ? block.owners : block.holder === null ? 1 : 0); }
        }
        for (const block of live) { forEachOwner(block, discount); }
        held.forEach(discount);

        return { owners, loans: loans.findLoose(new Set(held)) };
    }

    /** Termina lo que no guarda nadie, salvo lo que ya estaba así antes. */
    function endLoose({ owners, loans: started }, before) {
        for (const loan of started) {
            if (!before.loans.includes(loan)) { loans.end(loan, null); }
        }
        for (const [block, count] of owners) {
            const extra = count - (before.owners.get(block) ?? 0);

            if (extra > 0) {
                if (block.isShared) { block.owners -= extra; }
                if (!block.isShared || block.owners === 0) { releaseAll(block, Cause.ENDED); }
            }
        }
    }

    // --- Dos punteros ------------------------------------------------------------------

    /** El mismo sitio del mismo bloque: una estructura y su primer campo empiezan juntos. */
    const isSame = (left, right) => areTogether(left, right) && left.address === right.address;

    /** Si apuntan al mismo bloque. */
    const areTogether = (left, right) => wholeOf(left.block) === wholeOf(right.block);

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
        const bytes = span(left, right);
        const isSameField = left.block.whole !== null && right.block.whole !== null && left.block.address === right.block.address;

        if (left.block !== right.block && !isSameField) {
            fail("Los dos punteros no recorren los mismos elementos: al menos uno apunta a un campo.");
        }

        return bytes / left.block.type.size;
    }

    // --- Zonas -------------------------------------------------------------------------

    /** Una parte de un bloque: `count` elementos desde donde apunta. */
    function requireZone(pointer, count, name, isWritten = false) {
        if (!isPointer(pointer)) {
            fail(`«${name}» necesita un puntero, y recibió ${values.describeKind(pointer)}.`);
        }
        if (!Number.isInteger(count) || count < 0) {
            fail(`«${name}» necesita una cantidad entera, desde cero, y recibió ` +
                `${typeof count === "number" ? values.write(count) : values.describeKind(count)}.`);
        }

        const block = requireTarget(pointer, null);

        if (block.isOwned) { loans.guard(pointer, isWritten, null); }
        if (pointer.index + count > block.count) {
            fail(`«${name}» llegaría al elemento ${pointer.index + count - 1} de un bloque que tiene ${countElements(block.count)}.`);
        }

        return block;
    }

    function requireSameType(left, right, name) {
        if (left.type !== right.type) {
            fail(`«${name}» necesita dos bloques del mismo tipo, y recibió uno de «${left.type.name}» y otro de «${right.type.name}».`);
        }
    }

    /** Con una copia, lo que posee la zona tendría dos dueños. */
    function rejectOwners({ block, index, address }, count, name) {
        for (let step = 0; step < (wholeOf(block).mayOwn ? count : 0); step += 1) {
            for (const { name: field, type, offset } of block.type.parts) {
                if (type.isPointer && isOwner(load(block, type, address + step * block.type.size + offset))) {
                    fail(`«${name}» no copia ${field === null ? "" : `el campo «${field}» d`}el elemento ${index + step}, ` +
                        `que es dueño de su bloque: tendría dos dueños. ${chooseHow}`);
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
        const to = requireZone(target, count, name, true);
        const from = requireZone(source, count, name);

        requireSameType(to, from, name);

        const { type } = to;
        const size = count * type.size;
        const [start, begin] = [target.address, source.address];

        if (!allowsOverlap && wholeOf(to) === wholeOf(from) && Math.abs(start - begin) < size) {
            fail(`«${name}» no puede copiar entre dos zonas que se pisan. «${names.MOVE}» sí puede.`);
        }
        rejectOwners(source, count, name);

        new Uint8Array(view.buffer).copyWithin(start, begin, begin + size);
        // Dentro del mismo bloque, el orden evita leer lo que ya se escribió.
        const isForward = start <= begin;
        const replaced = [];

        for (let step = 0; step < count; step += 1) {
            const element = (isForward ? step : count - 1 - step) * type.size;

            for (const { type: kind, offset } of type.parts) {
                const [at, origin] = [start + element + offset, begin + element + offset];
                const bit = 1 << (at & 7);

                if (kind.isPointer) {
                    const previous = recordPointer(to, at, load(from, kind, origin));

                    if (previous !== null) { replaced.push(previous); }
                }
                if (hasValue(origin)) { written[at >> 3] |= bit; } else { written[at >> 3] &= ~bit; }
            }
        }
        replaced.forEach(drop);
    }

    function fill(target, value, count) {
        const block = requireZone(target, count, names.FILL, true);
        const { type } = block;

        requireSimple(block, names.FILL);
        requireValue(type, value);
        if (isOwner(value)) { fail(`«${names.FILL}» guarda lo mismo en varios elementos, y un bloque sólo tiene un dueño.`); }
        for (let step = 0; step < count; step += 1) { store(block, type, target.address + step * type.size, value); }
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
    function loadPart(pointer, step, { name: field, type, offset }, name) {
        const address = pointer.address + step * pointer.block.type.size + offset;

        if (!hasValue(address)) {
            const position = `${pointer.index + step} de su bloque`;

            fail(`«${name}» llegó a ${field === null ? `un elemento sin valor: el ${position}` : `un campo sin valor: «${field}», del elemento ${position}`}. ` +
                adviseValue(pointer.block));
        }

        return load(pointer.block, type, address);
    }

    /** Las estructuras se comparan campo a campo, sin mirar los bytes que no se usan. */
    function compare(left, right, count) {
        requireSameType(requireZone(left, count, names.COMPARE), requireZone(right, count, names.COMPARE), names.COMPARE);

        for (let step = 0; step < count; step += 1) {
            for (const part of left.block.type.parts) {
                const result = order(loadPart(left, step, part, names.COMPARE), loadPart(right, step, part, names.COMPARE));

                if (result !== 0) { return result; }
            }
        }

        return 0;
    }

    /** El primer elemento con ese valor, o null. */
    function find(source, value, count) {
        const block = requireZone(source, count, names.FIND);

        requireSimple(block, names.FIND);
        requireValue(block.type, value);
        if (block.isOwned) { rejectLoosePointer(source, null); }
        for (let step = 0; step < count; step += 1) {
            if (order(loadPart(source, step, block.type.parts[0], names.FIND), value ?? null) === 0) {
                return new Pointer(block, source.index + step);
            }
        }

        return null;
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
            const loan = pointer.block.release === null ? findEndingLoan(pointer) : null;

            return loan === null ? null : { place: describePlace(loan.place), isPart: loan.block !== pointer.block, isMethod: loan.isMethod };
        },
        requireMethod,
        receive,
        canLend: loans.canLend,
        /** `Compartir(pointer)` */
        share(pointer) {
            requireShared(pointer, names.SHARE);

            return share(pointer);
        },
        weaken,
        countOwners,
        isAlive,
        findCycles,
        findLoose,
        endLoose,
        isShared: ({ block }) => block.isShared,
        isManual: value => isPointer(value) && !value.block.isOwned,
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
        isMoved: ({ block }) => block.release?.cause === Cause.MOVED,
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
            const { count, type } = requireBlock(pointer, name);

            return count * type.size;
        },
        /** Los bloques sin liberar, en el orden en que se reservaron. */
        blocks: () => [...live],
        describeEnd,
        /** Lo que hay en una parte de un elemento, sin comprobar nada; `undefined` si no tiene valor. */
        peek(block, position, { type, offset }) {
            const address = block.address + position * block.type.size + offset;

            return hasValue(address) ? load(block, type, address) : undefined;
        },
        /** `inUse` y `peak` cuentan los bytes pedidos, no los que ocupa el redondeo. */
        measure: () => ({ ...space.measure(), inUse, peak }),
        holes: space.holes
    };
}
