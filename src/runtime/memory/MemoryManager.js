/**
 * La memoria de un programa: sus bloques, los punteros a ellos y lo que contienen.
 *
 * Es autocontenida: ver `createMemoryTypes`.
 *
 * Un puntero recuerda su reserva, no sólo una dirección. Por eso se reconoce el que
 * caducó aunque otro bloque ocupe ya el mismo sitio. En los bytes sólo cabe la
 * dirección, así que cada bloque guarda aparte los punteros que contiene.
 *
 * Todo lo que un programa lee o escribe pasa por `locate`.
 *
 * @param {{
 *   names: Record<string, string>,
 *   values: ReturnType<typeof import("../../language/ValueRules.js").createValueRules>,
 *   createSpace: typeof import("./MemorySpace.js").createMemorySpace,
 *   describePlace: (place: any) => string,
 *   limit?: number
 * }} options
 * `names`: nombres públicos de las funciones, para los mensajes.
 * `describePlace`: dónde ocurrió algo, como «la línea 4». Recibe lo mismo que
 * `reserve`, `resize` y `release`, que sólo lo guardan.
 */
export function createMemoryManager({ names, values, createSpace, describePlace, limit = 2 ** 30 }) {
    // Un bit por byte: si ahí empieza un elemento que ya tiene valor.
    const BITS = 8;
    let view = new DataView(new ArrayBuffer(0));
    let written = new Uint8Array(0);
    let inUse = 0;
    let peak = 0;
    /** Los bloques sin liberar, en el orden en que se reservaron. */
    const live = new Set();

    const space = createSpace({ limit, enlarge });

    enlarge(space.measure().acquired);

    class Pointer {
        constructor(block, index) {
            this.block = block;
            this.index = index;
        }

        /** Lo distingue de cualquier otro objeto, también desde otra función autocontenida. */
        get isMemoryPointer() { return true; }

        get address() { return this.block.address + this.index * this.block.type.size; }

        /** Como se escribe en CLRS. */
        toString() { return `0x${this.address.toString(16)}`; }

        /** Una operación que no es de punteros, como `p * 2`: JavaScript operaría con su texto. */
        [Symbol.toPrimitive](hint) {
            return hint === "string"
                ? this.toString()
                : fail("Un puntero sólo se puede avanzar con «+» y «-», restar a otro o comparar.");
        }
    }

    const isPointer = value => value instanceof Pointer;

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

    /** El nombre de lo que apunta, si se escribió uno. */
    const subject = name => name === null ? "El puntero" : `«${name}»`;

    function explainReleased({ release, place }, name) {
        return release.isResize
            ? `${subject(name)} apunta al bloque de antes de «${names.RESIZE}», en ${describePlace(release.place)}. ` +
                "Usa el puntero que devolvió esa llamada."
            : `${subject(name)} apunta a un bloque que se liberó en ${describePlace(release.place)}. ` +
                `Se había reservado en ${describePlace(place)}.`;
    }

    /** El bloque al que apunta una variable del programa, sin liberar. */
    function requireTarget(target, name) {
        if (target == null) {
            fail(`«${name}» vale NULO y no apunta a nada. Antes hay que reservar un bloque, o crear un arreglo con «[]».`);
        }
        if (target.block.release !== null) {
            fail(explainReleased(target.block, name));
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

        fail(target.index === 0
            ? `El índice ${index} está fuera del bloque «${name}», que tiene ${countElements(block.count)}.`
            : `«${label ?? `${name}[${index}]`}» está fuera del bloque, que tiene ${countElements(block.count)}. ` +
                `«${name}» apunta ${target.index === block.count ? "justo después del último" : `a su elemento ${target.index}`}.`);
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

        if (block.release !== null) {
            fail(block.release.isResize
                ? `Este bloque es el de antes de «${names.RESIZE}», en ${describePlace(block.release.place)}. ` +
                    "Usa el puntero que devolvió esa llamada."
                : `Este bloque ya se liberó en ${describePlace(block.release.place)}. ` +
                    `Se había reservado en ${describePlace(block.place)}.`);
        }
        if (index !== 0) {
            fail(`«${name}» necesita el comienzo del bloque, y recibió un puntero a su elemento ${index}.`);
        }

        return block;
    }

    // --- Bloques --------------------------------------------------------------------

    function addBlock(address, size, type, count, alignment, place) {
        const block = { address, size, type, count, alignment, place, release: null, pointers: null };

        live.add(block);
        inUse += count * type.size;
        peak = Math.max(peak, inUse);

        return block;
    }

    function removeBlock(block, place, isResize) {
        block.release = { place, isResize };
        block.pointers = null;
        live.delete(block);
        inUse -= block.count * block.type.size;
    }

    /** Marca unos bytes como escritos o sin escribir. Empiezan y terminan en un múltiplo de 8. */
    const mark = (address, size, isWritten) => {
        written.fill(isWritten ? 255 : 0, address / BITS, (address + size) / BITS);
    };

    /**
     * @param {import("./MemoryTypes.js").MemoryType} type
     * @param {number} count
     * @param {{ place?: any, isZeroed?: boolean, alignment?: number, name?: string }} [options]
     * `name`: la función que lo pide, para los mensajes.
     * @returns {Pointer|null} null si no hay memoria
     */
    function reserve(type, count, { place = null, isZeroed = false, alignment = 16, name = names.RESERVE } = {}) {
        requireCount(count, name);
        if (!Number.isInteger(alignment) || alignment < 1 || !Number.isInteger(Math.log2(alignment))) {
            fail(`La alineación debe ser una potencia de dos, como 16 o 64, y es ${values.write(alignment)}.`);
        }

        const size = space.roundUp(count * type.size);
        // Un bloque ya empieza en un múltiplo de 16.
        const multiple = Math.max(16, alignment);
        const address = size > limit ? null : space.reserve(size, multiple);

        if (address === null) { return null; }

        // Lo que hubiera ahí sigue en los bytes, como en C, pero no se puede leer.
        mark(address, size, isZeroed);
        if (isZeroed) { new Uint8Array(view.buffer, address, size).fill(0); }

        const block = addBlock(address, size, type, count, multiple, place);

        if (isZeroed) { clearRest(block); }

        return new Pointer(block, 0);
    }

    function release(pointer, { place = null, name = names.RELEASE } = {}) {
        if (pointer == null) { return; }

        const block = requireBlock(pointer, name);

        removeBlock(block, place, false);
        space.release(block.address, block.size);
    }

    /**
     * Crece o encoge donde está si puede; si no, se muda. Los punteros anteriores
     * dejan de valer en los dos casos, para que un programa no dependa de la suerte.
     *
     * @returns {Pointer|null} null si no hay memoria; el bloque sigue como estaba
     */
    function resize(pointer, count, { place = null, name = names.RESIZE } = {}) {
        const block = requireBlock(pointer, name);

        requireCount(count, name);

        const { type, alignment } = block;
        const size = space.roundUp(count * type.size);

        if (size > limit) { return null; }

        const kept = Math.min(size, block.size);
        const stays = space.resize(block.address, block.size, size);
        const address = stays ? block.address : space.reserve(size, alignment);

        if (address === null) { return null; }

        const { pointers } = block;

        // Al mudarse, el bloque viejo y el nuevo existen a la vez, y cuenta para el máximo.
        if (stays) { removeBlock(block, place, true); }

        const next = addBlock(address, size, type, count, alignment, place);

        if (!stays) {
            new Uint8Array(view.buffer).copyWithin(address, block.address, block.address + kept);
            written.copyWithin(address / BITS, block.address / BITS, (block.address + kept) / BITS);
            removeBlock(block, place, true);
            space.release(block.address, block.size);
        }
        mark(address + kept, size - kept, false);
        clearRest(next);
        next.pointers = pointers;

        return new Pointer(next, 0);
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

        if (!hasValue(target.block, position)) {
            fail(`«${label ?? `${name}[${index}]`}» no tiene ningún valor todavía. ` +
                `«${names.RESERVE_ZEROED}» da un bloque lleno de ceros.`);
        }

        return load(target.block, position);
    }

    function hasValue({ address, type }, position) {
        const at = address + position * type.size;

        return (written[at >> 3] & (1 << (at & 7))) !== 0;
    }

    /** Un elemento que tiene valor. */
    function load({ address, type, pointers }, position) {
        return type.isPointer
            ? pointers?.[position] ?? null
            : type.read(view, address + position * type.size);
    }

    /** `nombre[índice] = valor`, o `*nombre = valor` */
    function write(target, index, value, name, label) {
        const position = locate(target, index, name, label);
        const problem = target.block.type.explain(value);

        if (problem !== null) { fail(problem); }
        store(target.block, position, value);
    }

    /** Guarda un valor que ya se comprobó. */
    function store(block, position, value) {
        const { type } = block;
        const address = block.address + position * type.size;

        if (type.isPointer) {
            block.pointers ??= [];
            block.pointers[position] = value ?? null;
            type.write(view, address, value?.address ?? 0);
        } else {
            type.write(view, address, value);
        }
        written[address >> 3] |= 1 << (address & 7);
    }

    // --- Dos punteros ------------------------------------------------------------------

    const isSame = (left, right) => left.block === right.block && left.index === right.index;

    /** Los elementos que hay entre dos punteros del mismo bloque. */
    function distance(left, right) {
        for (const pointer of [left, right]) { requireTarget(pointer, null); }
        if (left.block !== right.block) {
            fail("Los dos punteros son de bloques distintos: sólo se puede medir u ordenar dentro del mismo.");
        }

        return left.index - right.index;
    }

    // --- Zonas -------------------------------------------------------------------------

    /** Una parte de un bloque: `count` elementos desde donde apunta. */
    function requireZone(pointer, count, name) {
        if (!isPointer(pointer)) {
            fail(`«${name}» necesita un puntero, y recibió ${values.describeKind(pointer)}.`);
        }
        if (!Number.isInteger(count) || count < 0) {
            fail(`«${name}» necesita una cantidad entera, desde cero, y recibió ` +
                `${typeof count === "number" ? values.write(count) : values.describeKind(count)}.`);
        }

        const block = requireTarget(pointer, null);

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

    /**
     * Copia elementos, también los que no tienen valor: siguen sin tenerlo.
     *
     * @param {{ allowsOverlap?: boolean, name?: string }} [options]
     */
    function copy(target, source, count, { allowsOverlap = false, name = names.COPY } = {}) {
        const to = requireZone(target, count, name);
        const from = requireZone(source, count, name);

        requireSameType(to, from, name);
        if (!allowsOverlap && to === from && count > 0 && Math.abs(target.index - source.index) < count) {
            fail(`«${name}» no puede copiar entre dos zonas que se pisan. «${names.MOVE}» sí puede.`);
        }

        const { type } = to;
        const size = count * type.size;
        const [start, begin] = [target.address, source.address];

        new Uint8Array(view.buffer).copyWithin(start, begin, begin + size);
        // Dentro del mismo bloque, el orden evita leer lo que ya se escribió.
        const isForward = start <= begin;

        for (let step = 0; step < count; step += 1) {
            const offset = (isForward ? step : count - 1 - step) * type.size;
            const [at, origin] = [start + offset, begin + offset];
            const bit = 1 << (at & 7);

            if ((written[origin >> 3] & (1 << (origin & 7))) === 0) { written[at >> 3] &= ~bit; } else { written[at >> 3] |= bit; }
            if (type.isPointer) {
                to.pointers ??= [];
                to.pointers[target.index + offset / type.size] = from.pointers?.[source.index + offset / type.size] ?? null;
            }
        }
    }

    function fill(target, value, count) {
        const block = requireZone(target, count, names.FILL);
        const problem = block.type.explain(value);

        if (problem !== null) { fail(problem); }
        for (let step = 0; step < count; step += 1) { store(block, target.index + step, value); }
    }

    /** Un orden entre dos valores del mismo tipo. Dos punteros distintos se ordenan por su dirección. */
    function order(left, right) {
        if (isPointer(left) && isPointer(right)) { return isSame(left, right) ? 0 : left.address < right.address ? -1 : 1; }
        if (left === null || right === null) { return left === right ? 0 : left === null ? -1 : 1; }
        // Un carácter se ordena por su código; así también si ocupa dos posiciones de una cadena.
        const [first, second] = typeof left === "string" ? [left.codePointAt(0), right.codePointAt(0)] : [left, right];

        return first < second ? -1 : first > second ? 1 : 0;
    }

    /** Un elemento de una zona ya comprobada. */
    function loadFrom({ block, index }, step, name) {
        if (!hasValue(block, index + step)) {
            fail(`«${name}» llegó a un elemento sin valor: el ${index + step} de su bloque. ` +
                `«${names.RESERVE_ZEROED}» da un bloque lleno de ceros.`);
        }

        return load(block, index + step);
    }

    function compare(left, right, count) {
        requireSameType(requireZone(left, count, names.COMPARE), requireZone(right, count, names.COMPARE), names.COMPARE);

        for (let step = 0; step < count; step += 1) {
            const result = order(loadFrom(left, step, names.COMPARE), loadFrom(right, step, names.COMPARE));

            if (result !== 0) { return result; }
        }

        return 0;
    }

    /** El primer elemento con ese valor, o null. */
    function find(source, value, count) {
        const block = requireZone(source, count, names.FIND);
        const problem = block.type.explain(value);

        if (problem !== null) { fail(problem); }
        for (let step = 0; step < count; step += 1) {
            if (order(loadFrom(source, step, names.FIND), value ?? null) === 0) { return new Pointer(block, source.index + step); }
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
        isSame,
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
        /** Los bloques sin liberar. */
        blocks: () => [...live],
        /** `inUse` y `peak` cuentan los bytes pedidos, no los que ocupa el redondeo. */
        measure: () => ({ ...space.measure(), inUse, peak }),
        holes: space.holes
    };
}
