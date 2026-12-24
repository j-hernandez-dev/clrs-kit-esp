/**
 * Lee de una fuente TrueType lo que el PDF necesita: qué glifo dibuja cada
 * carácter y cuánto avanza. El archivo se incrusta completo.
 */
export class TrueTypeFont {
    #view;

    #tables = new Map();

    #glyphs = new Map();

    constructor(bytes, name) {
        this.bytes = bytes;
        this.name = name;
        this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

        for (let index = 0; index < this.#view.getUint16(4); index += 1) {
            const entry = 12 + index * 16;
            const tag = String.fromCharCode(...bytes.subarray(entry, entry + 4));
            this.#tables.set(tag, this.#view.getUint32(entry + 8));
        }

        const head = this.#table("head");
        const metrics = this.#table("hhea");
        this.unitsPerEm = this.#view.getUint16(head + 18);
        this.box = [36, 38, 40, 42].map(offset => this.#scale(this.#view.getInt16(head + offset)));
        this.ascent = this.#scale(this.#view.getInt16(metrics + 4));
        this.descent = this.#scale(this.#view.getInt16(metrics + 6));
        this.metricCount = this.#view.getUint16(metrics + 34);
        this.#readCharacters();
    }

    /** Glifo del carácter, o null si la fuente no lo tiene. */
    glyph(codePoint) {
        return this.#glyphs.get(codePoint) ?? null;
    }

    /** Avance del glifo en milésimas del tamaño de la fuente. */
    advance(glyph) {
        const index = Math.min(glyph, this.metricCount - 1);

        return this.#scale(this.#view.getUint16(this.#table("hmtx") + index * 4));
    }

    #scale(value) {
        return value * 1000 / this.unitsPerEm;
    }

    #table(tag) {
        const offset = this.#tables.get(tag);
        if (offset == null) { throw new Error(`La fuente ${this.name} no tiene la tabla ${tag}.`); }
        return offset;
    }

    #readCharacters() {
        const view = this.#view;
        const cmap = this.#table("cmap");

        for (let index = 0; index < view.getUint16(cmap + 2); index += 1) {
            const table = cmap + view.getUint32(cmap + 8 + index * 8);
            if (view.getUint16(table) === 4) { this.#readSegments(table); }
        }
    }

    /** Subtabla de formato 4: los caracteres del plano básico, por tramos. */
    #readSegments(table) {
        const view = this.#view;
        const size = view.getUint16(table + 6);

        for (let offset = 0; offset < size; offset += 2) {
            const end = view.getUint16(table + 14 + offset);
            const start = view.getUint16(table + 16 + size + offset);
            const delta = view.getUint16(table + 16 + size * 2 + offset);
            const rangePosition = table + 16 + size * 3 + offset;
            const range = view.getUint16(rangePosition);

            for (let code = start; code <= end && code < 0xFFFF; code += 1) {
                const base = range === 0
                    ? code
                    : view.getUint16(rangePosition + range + (code - start) * 2);
                const glyph = range !== 0 && base === 0 ? 0 : (base + delta) & 0xFFFF;
                if (glyph !== 0) { this.#glyphs.set(code, glyph); }
            }
        }
    }
}
