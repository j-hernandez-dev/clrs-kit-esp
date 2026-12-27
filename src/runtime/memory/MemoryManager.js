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

    /**
     * El campo de un elemento, para los punteros que da «Direccion(nodo.campo)»: se usa
     * como un bloque de un solo elemento, y caduca con el suyo.
     */
    class Field {
        constructor(owner, position, { name, type, offset }) {
            this.owner = owner;
            this.name = name;
            this.type = type;
            this.count = 1;
            this.address = owner.address + position * owner.type.size + offset;
        }

        get release() { return this.owner.release; }

        get place() { return this.owner.place; }
    }

    const isPointer = value => value instanceof Pointer;
    /** El bloque que se reservó, también si se apunta a un campo. */
    const ownerOf = block => block.owner ?? block;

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
    const listFields = type => {
        const names = type.parts.map(({ name }) => `«${name}»`);

        return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} y ${names.at(-1)}`;
    };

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

        if (target.index === 0) {
            fail(block.owner === null
                ? `El índice ${index} está fuera del bloque «${name}», que tiene ${countElements(block.count)}.`
                : `«${name}» apunta sólo al campo «${block.name}»: no llega a los demás.`);
        }
        rejectOutside(target, name, label ?? `${name}[${index}]`);
    }

    /** Un puntero que no está en ningún elemento de su bloque. */
    function rejectOutside({ block, index }, name, label) {
        fail(block.owner === null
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

        if (block.release !== null) {
            fail(block.release.isResize
                ? `Este bloque es el de antes de «${names.RESIZE}», en ${describePlace(block.release.place)}. ` +
                    "Usa el puntero que devolvió esa llamada."
                : `Este bloque ya se liberó en ${describePlace(block.release.place)}. ` +
                    `Se había reservado en ${describePlace(block.place)}.`);
        }
        if (block.owner !== null) {
            fail(`«${name}» necesita el comienzo del bloque, y recibió un puntero a su campo «${block.name}».`);
        }
        if (index !== 0) {
            fail(`«${name}» necesita el comienzo del bloque, y recibió un puntero a su elemento ${index}.`);
        }

        return block;
    }

    // --- Bloques --------------------------------------------------------------------

    function addBlock(address, size, type, count, alignment, place) {
        const block = { address, size, type, count, alignment, place, release: null, pointers: null, owner: null };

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
        if (!isLoop && (index < 0 || index > block.count) && block.owner !== null) {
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

        if (type.fields !== null) { rejectWhole(type, label ?? `${name}[${index}]`); }
        if (!hasValue(address)) { rejectEmpty(label ?? `${name}[${index}]`); }

        return load(block, type, address);
    }

    function rejectEmpty(label, detail = "") {
        fail(`«${label}» no tiene ningún valor todavía.${detail} «${names.RESERVE_ZEROED}» da un bloque lleno de ceros.`);
    }

    const hasValue = address => (written[address >> 3] & (1 << (address & 7))) !== 0;

    /** Lo que hay en una dirección que tiene valor. */
    function load(block, type, address) {
        if (!type.isPointer) { return type.read(view, address); }

        const owner = ownerOf(block);

        return owner.pointers?.[(address - owner.address) / type.size] ?? null;
    }

    /** `nombre[índice] = valor`, o `*nombre = valor` */
    function write(target, index, value, name, label) {
        const position = locate(target, index, name, label);
        const { block } = target;
        const { type } = block;

        if (type.fields !== null) { rejectWhole(type, label ?? `${name}[${index}]`); }
        requireValue(type, value);
        store(block, type, block.address + position * type.size, value);
    }

    function requireValue(type, value) {
        const problem = type.explain(value);

        if (problem !== null) { fail(problem); }
    }

    /** Guarda un valor que ya se comprobó. */
    function store(block, type, address, value) {
        if (type.isPointer) { recordPointer(block, type, address, value); }

        type.write(view, address, type.isPointer ? value?.address ?? 0 : value);
        written[address >> 3] |= 1 << (address & 7);
    }

    /** A qué reserva pertenece el puntero de una dirección. */
    function recordPointer(block, type, address, value) {
        const owner = ownerOf(block);

        owner.pointers ??= [];
        owner.pointers[(address - owner.address) / type.size] = value ?? null;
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

        if (!hasValue(address)) {
            rejectEmpty(`${name}.${field}`, target.block.count === 1 ? "" : ` Es del elemento ${target.index} de su bloque.`);
        }

        return load(target.block, part.type, address);
    }

    /** `nombre.campo = valor` */
    function writeField(target, field, value, name) {
        const part = locateField(target, field, name);

        requireValue(part.type, value);
        store(target.block, part.type, fieldAddress(target, part), value);
    }

    /** Un puntero a un campo. */
    function pointToField(target, field, name) {
        const part = locateField(target, field, name);

        return new Pointer(new Field(target.block, target.index, part), 0);
    }

    /** Un puntero a un elemento, que debe existir: el de `nombre[índice]` en `nombre[índice].campo`. */
    const pointTo = (target, index, name, label) => new Pointer(target.block, locate(target, index, name, label));

    /** Si apunta a un bloque de estructuras: sus elementos no son valores, sino sitios con campos. */
    const pointsToStructure = value => isPointer(value) && value.block.type.fields !== null;

    // --- Dos punteros ------------------------------------------------------------------

    /** El mismo sitio del mismo bloque: una estructura y su primer campo empiezan juntos. */
    const isSame = (left, right) => ownerOf(left.block) === ownerOf(right.block) && left.address === right.address;

    /** Los bytes que hay entre dos punteros del mismo bloque: su signo los ordena. */
    function span(left, right) {
        for (const pointer of [left, right]) { requireTarget(pointer, null); }
        if (ownerOf(left.block) !== ownerOf(right.block)) {
            fail("Los dos punteros son de bloques distintos: sólo se puede medir u ordenar dentro del mismo.");
        }

        return left.address - right.address;
    }

    /** Los elementos que hay entre dos punteros del mismo bloque. */
    function distance(left, right) {
        const bytes = span(left, right);
        const isSameField = left.block.owner !== null && right.block.owner !== null && left.block.address === right.block.address;

        if (left.block !== right.block && !isSameField) {
            fail("Los dos punteros no recorren los mismos elementos: al menos uno apunta a un campo.");
        }

        return bytes / left.block.type.size;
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

        const { type } = to;
        const size = count * type.size;
        const [start, begin] = [target.address, source.address];

        if (!allowsOverlap && ownerOf(to) === ownerOf(from) && Math.abs(start - begin) < size) {
            fail(`«${name}» no puede copiar entre dos zonas que se pisan. «${names.MOVE}» sí puede.`);
        }

        new Uint8Array(view.buffer).copyWithin(start, begin, begin + size);
        // Dentro del mismo bloque, el orden evita leer lo que ya se escribió.
        const isForward = start <= begin;

        for (let step = 0; step < count; step += 1) {
            const element = (isForward ? step : count - 1 - step) * type.size;

            for (const { type: kind, offset } of type.parts) {
                const [at, origin] = [start + element + offset, begin + element + offset];
                const bit = 1 << (at & 7);

                if (kind.isPointer) { recordPointer(to, kind, at, load(from, kind, origin)); }
                if (hasValue(origin)) { written[at >> 3] |= bit; } else { written[at >> 3] &= ~bit; }
            }
        }
    }

    function fill(target, value, count) {
        const block = requireZone(target, count, names.FILL);
        const { type } = block;

        requireSimple(block, names.FILL);
        requireValue(type, value);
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
                `«${names.RESERVE_ZEROED}» da un bloque lleno de ceros.`);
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
        isSame,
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
        /** Los bloques sin liberar. */
        blocks: () => [...live],
        /** `inUse` y `peak` cuentan los bytes pedidos, no los que ocupa el redondeo. */
        measure: () => ({ ...space.measure(), inUse, peak }),
        holes: space.holes
    };
}
