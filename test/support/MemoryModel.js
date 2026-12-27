import { pick } from "./RandomPrograms.js";

const FIRST_ADDRESS = 4096;
const alignUp = (address, alignment) => Math.ceil(address / alignment) * alignment;
const roundUp = size => alignUp(size, 16);

/** Un valor al azar que cabe en cada tipo, y lo que se lee después. */
const SAMPLES = {
    INTEGER_8: random => Math.floor(random() * 256) - 128,
    INTEGER_16: random => Math.floor(random() * 65536) - 32768,
    INTEGER_32: random => Math.floor(random() * 2 ** 32) - 2 ** 31,
    NATURAL_8: random => Math.floor(random() * 256),
    NATURAL_16: random => Math.floor(random() * 65536),
    NATURAL_32: random => Math.floor(random() * 2 ** 32),
    REAL_32: random => Math.fround((random() - 0.5) * 1e6),
    REAL_64: random => (random() - 0.5) * 1e12,
    BOOLEAN: random => random() < 0.5,
    CHARACTER: random => pick(random, ["a", "Z", "ñ", "é", "7", " ", "\n", "€", "😀"])
};
const EMPTY = Symbol("sin valor");
const zeroOf = key => key === "BOOLEAN" ? false : key === "CHARACTER" ? "\0" : key === "POINTER" ? null : 0;

/**
 * La misma memoria, escrita de la forma más simple: cada bloque es un arreglo normal
 * y los huecos se deducen cada vez de los bloques que quedan.
 */
export class MemoryModel {

    constructor(limit) {
        this.limit = limit;
        this.capacity = 65536;
        this.blocks = [];
        this.inUse = 0;
        this.peak = 0;
    }

    isFree(from, to) {
        return to <= this.capacity && this.blocks.every(({ address, size }) => to <= address || from >= address + size);
    }

    /** La primera dirección donde cabe, o null. */
    findAddress(size, alignment) {
        const hole = this.holes().find(({ address, size: free }) => alignUp(address, alignment) + size <= address + free);

        return hole === undefined ? null : alignUp(hole.address, alignment);
    }

    grow(size, alignment) {
        const used = Math.max(FIRST_ADDRESS, ...this.blocks.map(block => block.address + block.size));
        const needed = alignUp(used, alignment) + size;

        if (needed > this.limit) { return false; }
        this.capacity = Math.min(this.limit, Math.max(this.capacity * 2, needed));

        return true;
    }

    place(size, alignment) {
        return this.findAddress(size, alignment) ??
            (this.grow(size, alignment) ? this.findAddress(size, alignment) : null);
    }

    add(block) {
        this.blocks.push(block);
        this.inUse += block.bytes;
        this.peak = Math.max(this.peak, this.inUse);

        return block;
    }

    remove(block) {
        this.blocks.splice(this.blocks.indexOf(block), 1);
        this.inUse -= block.bytes;
    }

    reserve(key, elementSize, count, { isZeroed = false, alignment = 16 } = {}) {
        const bytes = elementSize * count;
        const size = roundUp(bytes);
        const address = this.place(size, Math.max(16, alignment));

        return address === null ? null : this.add({
            address, size, bytes, key, elementSize, alignment: Math.max(16, alignment),
            items: new Array(count).fill(isZeroed ? zeroOf(key) : EMPTY)
        });
    }

    resize(block, count) {
        const bytes = block.elementSize * count;
        const size = roundUp(bytes);
        const end = block.address + block.size;
        const next = {
            ...block, size, bytes, items: Array.from({ length: count }, (_, index) => block.items[index] ?? EMPTY)
        };

        // Un puntero NULO también es un valor.
        block.items.slice(0, count).forEach((item, index) => { next.items[index] = item; });

        const canStay = () => size <= block.size || this.isFree(end, block.address + size);

        // Sólo pide más memoria para quedarse donde está si después no hay nada.
        if (!canStay() && this.isFree(end, this.capacity)) { this.grow(size - block.size, 16); }
        if (canStay()) {
            this.remove(block);
            return this.add(next);
        }

        const address = this.place(size, block.alignment);

        if (address === null) { return null; }
        this.add(Object.assign(next, { address }));
        this.remove(block);

        return next;
    }

    /** Los huecos entre bloques, por dirección. */
    holes() {
        const holes = [];
        let from = FIRST_ADDRESS;

        for (const { address, size } of [...this.blocks].sort((a, b) => a.address - b.address)) {
            if (address > from) { holes.push({ address: from, size: address - from }); }
            from = address + size;
        }
        if (from < this.capacity) { holes.push({ address: from, size: this.capacity - from }); }

        return holes;
    }
}

export { EMPTY, SAMPLES };
