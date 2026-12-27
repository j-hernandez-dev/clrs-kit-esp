/**
 * El reparto de las direcciones: qué partes de la memoria están libres. No sabe qué
 * se guarda en ellas.
 *
 * Es autocontenida: ver `createMemoryTypes`.
 *
 * Todas las partes empiezan y miden un múltiplo de 16, como en un equipo de 64 bits.
 * Dos huecos seguidos siempre son uno solo.
 *
 * @param {{ limit: number, enlarge: (capacity: number) => boolean }} options
 * `limit`: bytes que nunca se superan.
 * `enlarge`: pide que la memoria mida `capacity` bytes; falso si el equipo no puede.
 */
export function createMemorySpace({ limit, enlarge }) {
    const UNIT = 16;
    // La dirección 0 es NULO, y los sistemas operativos tampoco dan las primeras.
    const FIRST_ADDRESS = 4096;
    let capacity = 65536;
    /** Los huecos, por dirección. */
    const holes = [{ address: FIRST_ADDRESS, size: capacity - FIRST_ADDRESS }];

    const alignUp = (address, alignment) => Math.ceil(address / alignment) * alignment;

    /** La política de asignación: el primer hueco donde cabe, o -1. */
    function firstFit(size, alignment) {
        for (let index = 0; index < holes.length; index += 1) {
            const { address, size: available } = holes[index];

            if (available >= size && alignUp(address, alignment) + size <= address + available) {
                return index;
            }
        }

        return -1;
    }

    /** El primer hueco que empieza en esa dirección o después. */
    function findHoleFrom(address) {
        let low = 0;
        let high = holes.length;

        while (low < high) {
            const middle = (low + high) >>> 1;

            if (holes[middle].address < address) { low = middle + 1; } else { high = middle; }
        }

        return low;
    }

    /** Ocupa una parte de un hueco; lo que sobra a cada lado sigue libre. */
    function occupy(index, address, size) {
        const hole = holes[index];
        const after = hole.address + hole.size - (address + size);

        hole.size = address - hole.address;
        if (hole.size > 0) {
            if (after > 0) { holes.splice(index + 1, 0, { address: address + size, size: after }); }
        } else if (after > 0) {
            hole.address = address + size;
            hole.size = after;
        } else {
            holes.splice(index, 1);
        }
    }

    /** Hace crecer la memoria hasta que quepa `size` después de lo último ocupado. */
    function grow(size, alignment) {
        const last = holes.at(-1);
        const end = last != null && last.address + last.size === capacity ? last.address : capacity;
        const needed = alignUp(end, alignment) + size;

        if (needed > limit) { return false; }

        // Al duplicarla, crecer muchas veces cuesta en total lo mismo que copiarla una.
        const previous = capacity;
        const next = [Math.min(limit, Math.max(capacity * 2, needed)), needed].find(enlarge);

        if (next === undefined) { return false; }
        capacity = next;
        release(previous, next - previous);

        return true;
    }

    /** @returns {number|null} la dirección, o null si no hay memoria */
    function reserve(size, alignment = UNIT) {
        let index = firstFit(size, alignment);

        if (index < 0) {
            if (!grow(size, alignment)) { return null; }
            index = firstFit(size, alignment);
        }

        const address = alignUp(holes[index].address, alignment);

        occupy(index, address, size);

        return address;
    }

    function release(address, size) {
        const index = findHoleFrom(address);
        const before = holes[index - 1];
        const after = holes[index];
        const joinsBefore = before !== undefined && before.address + before.size === address;
        const joinsAfter = after !== undefined && address + size === after.address;

        if (joinsBefore) {
            before.size += size + (joinsAfter ? after.size : 0);
            if (joinsAfter) { holes.splice(index, 1); }
        } else if (joinsAfter) {
            after.address = address;
            after.size += size;
        } else {
            holes.splice(index, 0, { address, size });
        }
    }

    /** Cambia el tamaño de una parte sin moverla. Falso si lo que sigue está ocupado. */
    function resize(address, size, nextSize) {
        const end = address + size;
        const extra = nextSize - size;

        if (extra <= 0) {
            if (extra < 0) { release(address + nextSize, -extra); }
            return true;
        }

        const fits = hole => hole !== undefined && hole.address === end && hole.size >= extra;
        const reachesEnd = () => end === capacity ||
            (holes.at(-1)?.address === end && end + holes.at(-1).size === capacity);
        let index = findHoleFrom(end);

        if (!fits(holes[index])) {
            if (!reachesEnd() || !grow(extra, UNIT)) { return false; }
            index = findHoleFrom(end);
        }
        occupy(index, end, extra);

        return true;
    }

    return {
        reserve,
        release,
        resize,
        /** Lo que ocupa de verdad un bloque de esos bytes. */
        roundUp: size => alignUp(size, UNIT),
        /** `acquired`: lo que mide la memoria; `reusable`: lo que suman los huecos. */
        measure: () => ({ limit, acquired: capacity, reusable: holes.reduce((sum, hole) => sum + hole.size, 0) }),
        holes: () => holes.map(hole => ({ ...hole }))
    };
}
