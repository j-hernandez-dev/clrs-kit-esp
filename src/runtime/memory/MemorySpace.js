/**
 * El reparto de las direcciones: qué partes de la memoria están libres. No sabe qué
 * se guarda en ellas.
 *
 * Es autocontenida: ver `createMemoryTypes`.
 *
 * Todas las partes empiezan y miden un múltiplo de 16, como en un equipo de 64 bits.
 * Dos huecos seguidos siempre son uno solo.
 *
 * Los huecos van por dirección y en grupos. Así, aunque haya muchos, abrir o cerrar uno sólo
 * mueve los de su grupo, y buscar sitio se salta los grupos donde ninguno es bastante grande.
 *
 * @param {{ limit: number }} options `limit`: bytes que nunca se superan.
 */
export function createMemorySpace({ limit }) {
    const UNIT = 16;
    const GROUP_LIMIT = 256;
    // La dirección 0 es NULO, y los sistemas operativos tampoco dan las primeras.
    const FIRST_ADDRESS = 4096;
    let capacity = 65536;
    /** Lo que suman los huecos. */
    let reusable = capacity - FIRST_ADDRESS;

    /**
     * Unos huecos seguidos. `largest`: ninguno mide más, y puede que todos midan menos. Sólo está
     * vacío si no hay ningún hueco, y entonces es el único grupo.
     */
    class Group {
        addresses = new Uint32Array(GROUP_LIMIT);
        sizes = new Uint32Array(GROUP_LIMIT);
        length = 0;
        largest = 0;

        /** La posición del primero que empieza en esa dirección o después. */
        findFrom(address) {
            const { addresses } = this;
            let low = 0;
            let high = this.length;

            while (low < high) {
                const middle = (low + high) >>> 1;

                if (addresses[middle] < address) { low = middle + 1; } else { high = middle; }
            }

            return low;
        }

        change(index, address, size) {
            this.addresses[index] = address;
            this.sizes[index] = size;
            if (size > this.largest) { this.largest = size; }
        }

        insert(index, address, size) {
            const { addresses, sizes } = this;

            for (let at = this.length; at > index; at -= 1) {
                addresses[at] = addresses[at - 1];
                sizes[at] = sizes[at - 1];
            }
            this.length += 1;
            this.change(index, address, size);
        }

        remove(index) {
            const { addresses, sizes } = this;

            this.length -= 1;
            for (let at = index; at < this.length; at += 1) {
                addresses[at] = addresses[at + 1];
                sizes[at] = sizes[at + 1];
            }
        }

        /** Pasa la segunda mitad a otro grupo. */
        split() {
            const half = this.length >>> 1;
            const rest = new Group();

            rest.addresses.set(this.addresses.subarray(half, this.length));
            rest.sizes.set(this.sizes.subarray(half, this.length));
            rest.length = this.length - half;
            rest.largest = this.largest;
            this.length = half;

            return rest;
        }
    }

    const groups = [new Group()];

    groups[0].insert(0, FIRST_ADDRESS, reusable);

    const alignUp = (address, alignment) => Math.ceil(address / alignment) * alignment;

    /** El grupo donde está, o estaría, el hueco que empieza en una dirección. */
    function findGroup(address) {
        let low = 0;
        let high = groups.length - 1;

        while (low < high) {
            const middle = (low + high + 1) >>> 1;

            if (groups[middle].addresses[0] <= address) { low = middle; } else { high = middle - 1; }
        }

        return low;
    }

    function insert(at, index, address, size) {
        const group = groups[at];

        if (group.length < GROUP_LIMIT) {
            group.insert(index, address, size);

            return;
        }

        const rest = group.split();

        groups.splice(at + 1, 0, rest);
        if (index > group.length) { rest.insert(index - group.length, address, size); } else { group.insert(index, address, size); }
    }

    function remove(at, index) {
        groups[at].remove(index);
        if (groups[at].length === 0 && groups.length > 1) { groups.splice(at, 1); }
    }

    /** Ocupa una parte de un hueco; lo que sobra a cada lado sigue libre. */
    function occupy(at, index, address, size) {
        const group = groups[at];
        const start = group.addresses[index];
        const before = address - start;
        const after = start + group.sizes[index] - (address + size);

        reusable -= size;
        if (before > 0) {
            group.change(index, start, before);
            if (after > 0) { insert(at, index + 1, address + size, after); }
        } else if (after > 0) {
            group.change(index, address + size, after);
        } else {
            remove(at, index);
        }
    }

    /**
     * La política de asignación: el primer hueco donde cabe.
     *
     * @returns {number} la dirección que ocupa, o -1
     */
    function takeFirstFit(size, alignment) {
        for (let at = 0; at < groups.length; at += 1) {
            const group = groups[at];

            if (group.largest >= size) {
                const { addresses, sizes, length } = group;
                let largest = 0;

                for (let index = 0; index < length; index += 1) {
                    const available = sizes[index];

                    if (available >= size) {
                        const start = addresses[index];
                        const address = alignment === UNIT ? start : alignUp(start, alignment);

                        if (address + size <= start + available) {
                            occupy(at, index, address, size);

                            return address;
                        }
                    }
                    if (available > largest) { largest = available; }
                }
                group.largest = largest;
            }
        }

        return -1;
    }

    /** Desde dónde está libre el final de la memoria. */
    function findLastFree() {
        const { addresses, sizes, length } = groups.at(-1);

        return length > 0 && addresses[length - 1] + sizes[length - 1] === capacity ? addresses[length - 1] : capacity;
    }

    /** Hace crecer la memoria hasta que quepa `size` después de lo último ocupado. */
    function grow(size, alignment) {
        const needed = alignUp(findLastFree(), alignment) + size;

        if (needed > limit) { return false; }

        const previous = capacity;

        capacity = Math.min(limit, Math.max(capacity * 2, needed));
        release(previous, capacity - previous);

        return true;
    }

    /** @returns {number|null} la dirección, o null si no hay memoria */
    function reserve(size, alignment = UNIT) {
        const address = takeFirstFit(size, alignment);

        return address >= 0 ? address : grow(size, alignment) ? takeFirstFit(size, alignment) : null;
    }

    function release(address, size) {
        const at = findGroup(address);
        const group = groups[at];
        const index = group.findFrom(address);
        const { addresses, sizes } = group;
        // El hueco anterior siempre está en este grupo; el siguiente puede ser el primero de otro.
        const isLast = index === group.length;
        const following = isLast ? groups[at + 1] : group;
        const next = isLast ? 0 : index;
        const joinsBefore = index > 0 && addresses[index - 1] + sizes[index - 1] === address;
        const joinsAfter = following !== undefined && next < following.length && following.addresses[next] === address + size;

        reusable += size;
        if (joinsBefore) {
            group.change(index - 1, addresses[index - 1], sizes[index - 1] + size + (joinsAfter ? following.sizes[next] : 0));
            if (joinsAfter) { remove(isLast ? at + 1 : at, next); }
        } else if (joinsAfter) {
            following.change(next, address, size + following.sizes[next]);
        } else {
            insert(at, index, address, size);
        }
    }

    /** Ocupa justo desde una dirección, si ahí empieza un hueco donde cabe. */
    function occupyFrom(address, size) {
        const at = findGroup(address);
        const { addresses, sizes, length } = groups[at];
        const index = groups[at].findFrom(address);

        if (index === length || addresses[index] !== address || sizes[index] < size) { return false; }
        occupy(at, index, address, size);

        return true;
    }

    /** Cambia el tamaño de una parte sin moverla. Falso si lo que sigue está ocupado. */
    function resize(address, size, nextSize) {
        const end = address + size;
        const extra = nextSize - size;

        if (extra <= 0) {
            if (extra < 0) { release(address + nextSize, -extra); }

            return true;
        }

        return occupyFrom(end, extra) || (findLastFree() === end && grow(extra, UNIT) && occupyFrom(end, extra));
    }

    return {
        reserve,
        release,
        resize,
        /** Lo que ocupa de verdad un bloque de esos bytes. */
        roundUp: size => alignUp(size, UNIT),
        /** `acquired`: lo que mide la memoria; `reusable`: lo que suman los huecos. */
        measure: () => ({ limit, acquired: capacity, reusable }),
        holes: () => groups.flatMap(({ addresses, sizes, length }) =>
            Array.from({ length }, (_, index) => ({ address: addresses[index], size: sizes[index] })))
    };
}
