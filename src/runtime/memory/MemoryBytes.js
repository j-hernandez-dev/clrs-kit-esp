/**
 * Los bytes de la memoria: qué hay en cada dirección, y si ya tiene valor.
 *
 * Es autocontenida: ver `createMemoryTypes`.
 *
 * Van en segmentos, que se piden al sistema cuando los ocupa algún bloque y se le devuelven cuando
 * no los ocupa ninguno. Así la memoria crece sin copiar lo que había, y liberar un bloque grande se
 * nota enseguida en lo que ocupa el programa. Un elemento empieza en un múltiplo de lo que mide, y
 * por eso nunca queda entre dos.
 *
 * Detrás de sus bytes, cada segmento tiene un bit por cada uno: si ahí empieza un elemento con valor.
 *
 * Aquí no se comprueba si una dirección es de un bloque: ya lo hizo el gestor.
 */
export function createMemoryBytes() {
    const SEGMENT_BITS = 20;
    const SEGMENT = 2 ** SEGMENT_BITS;
    const MASK = SEGMENT - 1;
    /** Los segmentos vacíos que se guardan, porque pedir otro cuesta tiempo. */
    const SPARE_LIMIT = 4;

    class Segment {
        constructor() {
            const buffer = new ArrayBuffer(SEGMENT + SEGMENT / 8);

            // Leer y escribir números es más rápido con una vista; copiar y rellenar, con la otra.
            this.view = new DataView(buffer);
            this.content = new Uint8Array(buffer);
            /** Cuántos de sus bytes son de algún bloque. */
            this.used = 0;
            /**
             * Desde dónde no se ha usado nunca: ahí todo es cero y nada tiene valor. No se toca al reservarlo, y así
             * un bloque enorme sólo ocupa lo que se escribe en él.
             */
            this.unused = 0;
        }

        /**
         * Una parte pasa a ser de un bloque. Todavía no tiene valor o, con `isZeroed`, son ceros que sí lo tienen;
         * lo que hubiera sigue ahí, como en C, pero no se puede leer. Empieza y mide un múltiplo de 16.
         */
        occupy(start, end, isZeroed) {
            const dirty = Math.min(end, this.unused);

            this.used += end - start;
            if (isZeroed) {
                if (start < dirty) { this.content.fill(0, start, dirty); }
                this.mark(start, end, 0xFF);
            } else if (start < dirty) {
                this.mark(start, dirty, 0);
            }
            if (end > this.unused) { this.unused = end; }
        }

        /** Da valor, o se lo quita, a todos los bytes de una parte. */
        mark(start, end, bits) {
            // Lo más corriente son los bloques pequeños, y para ellos `fill` es lento.
            if (end - start <= 128) {
                for (let byte = start >> 3; byte < end >> 3; byte += 1) { this.view.setUint8(SEGMENT + byte, bits); }
            } else {
                this.content.fill(bits, SEGMENT + (start >> 3), SEGMENT + (end >> 3));
            }
        }
    }

    /** Cada uno en su posición, o null si no lo ocupa nadie. */
    const segments = [];
    /** Lo mismo, sólo con lo que hace falta en cada acceso. */
    const views = [];
    const spare = [];

    /** @returns {boolean} falso si el equipo no tiene más memoria; entonces no queda ocupado nada */
    function occupy(address, size, isZeroed = false) {
        for (let start = address; start < address + size;) {
            const index = start >>> SEGMENT_BITS;
            const end = Math.min(address + size, (index + 1) * SEGMENT);

            if ((segments[index] ?? null) === null && !openSegment(index)) {
                vacate(address, start - address);

                return false;
            }
            segments[index].occupy(start & MASK, end - index * SEGMENT, isZeroed);
            start = end;
        }

        return true;
    }

    function openSegment(index) {
        while (segments.length <= index) {
            segments.push(null);
            views.push(null);
        }
        try {
            segments[index] = spare.pop() ?? new Segment();
            views[index] = segments[index].view;

            return true;
        } catch (error) {
            if (error instanceof RangeError) { return false; }
            throw error;
        }
    }

    function vacate(address, size) {
        for (let start = address; start < address + size;) {
            const index = start >>> SEGMENT_BITS;
            const end = Math.min(address + size, (index + 1) * SEGMENT);

            segments[index].used -= end - start;
            if (segments[index].used === 0) { closeSegment(index); }
            start = end;
        }
    }

    function closeSegment(index) {
        const segment = segments[index];

        segments[index] = null;
        views[index] = null;
        // Con `transfer` vuelve ya al sistema, sin esperar a que pase el recolector de JavaScript.
        if (spare.length < SPARE_LIMIT) { spare.push(segment); } else { segment.view.buffer.transfer(0); }
    }

    // --- Qué tiene valor --------------------------------------------------------------

    function hasValue(address) {
        const at = address & MASK;

        return (views[address >>> SEGMENT_BITS].getUint8(SEGMENT + (at >> 3)) & (1 << (at & 7))) !== 0;
    }

    function setValue(address, isWritten) {
        const view = views[address >>> SEGMENT_BITS];
        const at = address & MASK;
        const byte = SEGMENT + (at >> 3);
        const bits = view.getUint8(byte);

        view.setUint8(byte, isWritten ? bits | (1 << (at & 7)) : bits & ~(1 << (at & 7)));
    }

    // --- Valores ----------------------------------------------------------------------

    /**
     * Lo que hay en una dirección, o `undefined` si no tiene valor.
     *
     * @param {string} format ver `createMemoryTypes`; no puede ser un puntero
     */
    function load(format, address) {
        const view = views[address >>> SEGMENT_BITS];
        const at = address & MASK;

        if ((view.getUint8(SEGMENT + (at >> 3)) & (1 << (at & 7))) === 0) { return undefined; }

        // Una función corta la puede integrar V8 en cada sitio que la usa.
        return format === "int32" ? view.getInt32(at, true) : take(view, at, format);
    }

    function take(view, at, format) {
        switch (format) {
            case "float64": return view.getFloat64(at, true);
            case "character": return String.fromCodePoint(view.getUint32(at, true));
            case "boolean": return view.getUint8(at) !== 0;
            case "uint8": return view.getUint8(at);
            case "int8": return view.getInt8(at);
            case "uint16": return view.getUint16(at, true);
            case "int16": return view.getInt16(at, true);
            case "uint32": return view.getUint32(at, true);
            default: return view.getFloat32(at, true);
        }
    }

    /**
     * Guarda un valor si cabe.
     *
     * @returns {boolean} falso si no cabe, y entonces no cambia nada: por qué lo dice el tipo
     */
    function store(format, address, value) {
        const view = views[address >>> SEGMENT_BITS];
        const at = address & MASK;

        if (format === "int32" && typeof value === "number") {
            if ((value | 0) !== value) { return false; }
            view.setInt32(at, value, true);
        } else if (!put(view, at, format, value)) {
            return false;
        }

        const byte = SEGMENT + (at >> 3);

        view.setUint8(byte, view.getUint8(byte) | (1 << (at & 7)));

        return true;
    }

    function put(view, at, format, value) {
        if (typeof value !== "number") { return putOther(view, at, format, value); }

        switch (format) {
            case "float64":
                view.setFloat64(at, value, true);

                return true;
            case "uint8":
                if ((value & 0xFF) !== value) { return false; }
                view.setUint8(at, value);

                return true;
            case "int8":
                if (value << 24 >> 24 !== value) { return false; }
                view.setInt8(at, value);

                return true;
            case "uint16":
                if ((value & 0xFFFF) !== value) { return false; }
                view.setUint16(at, value, true);

                return true;
            case "int16":
                if (value << 16 >> 16 !== value) { return false; }
                view.setInt16(at, value, true);

                return true;
            case "uint32":
                if (value >>> 0 !== value) { return false; }
                view.setUint32(at, value, true);

                return true;
            case "float32":
                // Un número finito que al redondearse deja de serlo.
                if (Number.isFinite(value) && !Number.isFinite(Math.fround(value))) { return false; }
                view.setFloat32(at, value, true);

                return true;
            default:
                return false;
        }
    }

    function putOther(view, at, format, value) {
        if (format === "boolean" && typeof value === "boolean") {
            view.setUint8(at, value ? 1 : 0);

            return true;
        }
        if (format !== "character" || typeof value !== "string") { return false; }

        const first = value.codePointAt(0);

        // Un símbolo como «😀» son dos posiciones de una cadena, pero un solo carácter.
        if (first === undefined || value.length !== (first > 0xFFFF ? 2 : 1)) { return false; }
        view.setUint32(at, first, true);

        return true;
    }

    // Un puntero son dos números de 32 bits: a dónde apunta y su enlace, que es cosa del gestor.
    const targetAt = address => views[address >>> SEGMENT_BITS].getInt32(address & MASK, true);

    /** El enlace que hay en una dirección, o -1 si no tiene valor. */
    function linkAt(address) {
        const view = views[address >>> SEGMENT_BITS];
        const at = address & MASK;

        return (view.getUint8(SEGMENT + (at >> 3)) & (1 << (at & 7))) === 0 ? -1 : view.getUint32(at + 4, true);
    }

    function storeLink(address, target, link) {
        const view = views[address >>> SEGMENT_BITS];
        const at = address & MASK;
        const byte = SEGMENT + (at >> 3);

        view.setInt32(at, target, true);
        view.setInt32(at + 4, link, true);
        view.setUint8(byte, view.getUint8(byte) | (1 << (at & 7)));
    }

    // --- Copias -----------------------------------------------------------------------

    /**
     * Copia unos bytes y qué tiene valor en ellos, aunque las dos partes se pisen.
     *
     * @param {number} unit cada cuántos bytes puede empezar un valor
     */
    function copy(target, source, size, unit) {
        // En este orden no se escribe donde falta por leer.
        const isForward = target <= source;

        for (let done = 0; done < size;) {
            const rest = size - done;
            // Lo que cabe sin cambiar de segmento, desde el principio o desde el final.
            const length = isForward
                ? Math.min(rest, SEGMENT - ((target + done) & MASK), SEGMENT - ((source + done) & MASK))
                : Math.min(rest, ((target + rest - 1) & MASK) + 1, ((source + rest - 1) & MASK) + 1);
            const offset = isForward ? done : rest - length;

            copyBytes(target + offset, source + offset, length);
            copyMarks(target + offset, source + offset, length, unit, isForward);
            done += length;
        }
    }

    /** Sólo los bytes de unas partes que no cambian de segmento. */
    function copyBytes(target, source, size) {
        const from = segments[source >>> SEGMENT_BITS].content;
        const to = segments[target >>> SEGMENT_BITS].content;
        const start = source & MASK;

        if (from === to) { to.copyWithin(target & MASK, start, start + size); } else { to.set(from.subarray(start, start + size), target & MASK); }
    }

    /** Qué tiene valor en unas partes que no cambian de segmento. */
    function copyMarks(target, source, size, unit, isForward) {
        // Si van en el mismo bit de cada byte, se copian de ocho en ocho.
        const isWhole = ((target - source) & 7) === 0;
        const before = isWhole ? Math.min(size, -target & 7) : size;
        const after = isWhole ? size - ((size - before) & 7) : size;
        const copyEach = (start, end) => {
            for (let done = 0; done < end - start; done += unit) {
                const offset = isForward ? start + done : end - unit - done;

                setValue(target + offset, hasValue(source + offset));
            }
        };

        copyEach(isForward ? 0 : after, isForward ? before : size);
        if (after > before) {
            const from = segments[source >>> SEGMENT_BITS].content;
            const to = segments[target >>> SEGMENT_BITS].content;
            const start = SEGMENT + (((source + before) & MASK) >> 3);
            const end = start + ((after - before) >> 3);
            const at = SEGMENT + (((target + before) & MASK) >> 3);

            if (from === to) { to.copyWithin(at, start, end); } else { to.set(from.subarray(start, end), at); }
        }
        copyEach(isForward ? after : 0, isForward ? size : before);
    }

    return { occupy, vacate, hasValue, setValue, load, store, targetAt, linkAt, storeLink, copy, copyBytes };
}
