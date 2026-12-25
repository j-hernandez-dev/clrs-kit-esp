import { PdfPage } from "./PdfPage.js";
import { StandardFont } from "./StandardFont.js";

const encoder = new TextEncoder();
const HEADER = Uint8Array.of(0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A);

/**
 * Escritor mínimo de PDF 1.7: páginas, texto con fuentes estándar o
 * incrustadas, trazos, imágenes y enlaces a otras partes del documento. No
 * admite acciones, enlaces externos ni formularios.
 */
export class PdfDocument {
    #objects = [];

    #pages = [];

    #fonts = new Map();

    #images = new Map();

    #destinations = new Map();

    constructor({ width, height, title, subject, creator, language = "es", created = new Date() }) {
        this.width = width;
        this.height = height;
        this.information = { title, subject, creator, created };
        this.language = language;
    }

    get pages() {
        return this.#pages;
    }

    addPage() {
        const page = new PdfPage(this);
        this.#pages.push(page);
        return page;
    }

    /** Nombre de la fuente en las páginas y los glifos que se han usado. */
    font(font) {
        let entry = this.#fonts.get(font);
        if (entry == null) {
            entry = { name: `F${this.#fonts.size + 1}`, used: new Map() };
            this.#fonts.set(font, entry);
        }
        return entry;
    }

    /**
     * `data` son los canales RGB, o las filas ya comprimidas de un PNG RGB si
     * lleva `png`. `mask` es la opacidad de cada punto.
     *
     * @param {{ width: number, height: number, data: Uint8Array, mask?: Uint8Array, png?: boolean }} image
     */
    image(image) {
        let name = this.#images.get(image);
        if (name == null) {
            name = `I${this.#images.size + 1}`;
            this.#images.set(image, name);
        }
        return name;
    }

    /** Un lugar al que se puede enlazar. Si el nombre se repite, vale el primero. */
    addDestination(name, page, top) {
        if (!this.#destinations.has(name)) {
            this.#destinations.set(name, { page, top });
        }
    }

    async save() {
        this.#objects = [];
        const catalog = this.#add(null);
        const tree = this.#add(null);
        const fonts = [];
        const images = [];

        for (const [font, entry] of this.#fonts) {
            fonts.push(`/${entry.name} ${reference(await this.#writeFont(font, entry.used))}`);
        }
        for (const [image, name] of this.#images) {
            images.push(`/${name} ${reference(await this.#writeImage(image))}`);
        }

        const resources = this.#add(`<< /Font << ${fonts.join(" ")} >> /XObject << ${images.join(" ")} >> >>`);
        const pages = [];
        for (const page of this.#pages) {
            const content = await this.#writeStream("", encoder.encode(page.content));
            pages.push(this.#add(
                `<< /Type /Page /Parent ${reference(tree)} /MediaBox [0 0 ${this.width} ${this.height}] ` +
                `/Resources ${reference(resources)} /Contents ${reference(content)} >>`
            ));
        }

        this.#writeLinks(pages);

        const { title, subject, creator, created } = this.information;
        const information = this.#add(
            `<< /Title ${textString(title)} /Subject ${textString(subject)} /Creator ${textString(creator)} ` +
            `/Producer ${textString(creator)} /CreationDate (${dateString(created)}) >>`
        );
        this.#objects[tree - 1] = `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map(reference).join(" ")}] >>`;
        this.#objects[catalog - 1] =
            `<< /Type /Catalog /Pages ${reference(tree)} /Lang ${textString(this.language)} ` +
            "/ViewerPreferences << /DisplayDocTitle true >> >>";

        return assemble(this.#objects, catalog, information);
    }

    /** Los enlaces necesitan que todas las páginas tengan ya su número. */
    #writeLinks(pages) {
        this.#pages.forEach((page, index) => {
            const links = page.links.filter(({ name }) => this.#destinations.has(name)).map(({ name, box }) => {
                const { page: target, top } = this.#destinations.get(name);

                return this.#add(
                    `<< /Type /Annot /Subtype /Link /Rect [${box.join(" ")}] /Border [0 0 0] ` +
                    `/Dest [${reference(pages[this.#pages.indexOf(target)])} /XYZ null ${top} null] >>`
                );
            });

            if (links.length > 0) {
                const id = pages[index] - 1;
                this.#objects[id] = this.#objects[id].replace(/ >>$/u, () => ` /Annots [${links.map(reference).join(" ")}] >>`);
            }
        });
    }

    #add(object) {
        this.#objects.push(object);
        return this.#objects.length;
    }

    async #writeStream(dictionary, bytes, compressed = false) {
        const data = compressed ? bytes : await deflate(bytes);
        return this.#add({ dictionary: `<< ${dictionary} /Filter /FlateDecode /Length ${data.length} >>`, data });
    }

    async #writeImage({ width, height, data, mask, png = false }) {
        const size = `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /BitsPerComponent 8`;
        const transparency = mask == null
            ? ""
            : ` /SMask ${reference(await this.#writeStream(`${size} /ColorSpace /DeviceGray`, mask))}`;

        const filters = png ? ` /DecodeParms << /Predictor 15 /Colors 3 /Columns ${width} >>` : "";

        return this.#writeStream(`${size} /ColorSpace /DeviceRGB${transparency}${filters}`, data, png);
    }

    async #writeFont(font, used) {
        if (font instanceof StandardFont) {
            return this.#add(
                `<< /Type /Font /Subtype /Type1 /BaseFont /${font.name} /Encoding /WinAnsiEncoding ` +
                `/FirstChar 32 /LastChar 255 /Widths [${font.widths.join(" ")}] >>`
            );
        }

        const file = await this.#writeStream(`/Length1 ${font.bytes.length}`, font.bytes);
        const glyphs = [...used.keys()].sort((left, right) => left - right);
        const descriptor = this.#add(
            `<< /Type /FontDescriptor /FontName /${font.name} /Flags 4 /FontBBox [${font.box.map(Math.round).join(" ")}] ` +
            `/ItalicAngle 0 /Ascent ${Math.round(font.ascent)} /Descent ${Math.round(font.descent)} ` +
            `/CapHeight ${Math.round(font.ascent)} /StemV 80 /FontFile2 ${reference(file)} >>`
        );
        const widths = glyphs.map(glyph => `${glyph} [${Math.round(font.advance(glyph))}]`).join(" ");
        const descendant = this.#add(
            `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${font.name} /CIDToGIDMap /Identity ` +
            "/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> " +
            `/FontDescriptor ${reference(descriptor)} /W [${widths}] >>`
        );
        const characters = await this.#writeStream("", encoder.encode(characterMap(used)));

        return this.#add(
            `<< /Type /Font /Subtype /Type0 /BaseFont /${font.name} /Encoding /Identity-H ` +
            `/DescendantFonts [${reference(descendant)}] /ToUnicode ${reference(characters)} >>`
        );
    }
}

/** Texto en UTF-16, como lo admite cualquier cadena de un PDF. */
export function textString(value) {
    return `<FEFF${utf16(String(value ?? ""))}>`;
}

function utf16(text) {
    let result = "";
    for (let index = 0; index < text.length; index += 1) { result += hex(text.charCodeAt(index)); }
    return result;
}

function hex(value) {
    return value.toString(16).toUpperCase().padStart(4, "0");
}

function reference(id) {
    return `${id} 0 R`;
}

function dateString(date) {
    const two = value => String(value).padStart(2, "0");
    const offset = -date.getTimezoneOffset();
    const hours = two(Math.floor(Math.abs(offset) / 60));

    return `D:${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}` +
        `${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}` +
        `${offset < 0 ? "-" : "+"}${hours}'${two(Math.abs(offset) % 60)}`;
}

/** Tabla de glifo a carácter: permite buscar y copiar el texto. */
function characterMap(used) {
    const entries = [...used].map(([glyph, codePoint]) =>
        `<${hex(glyph)}> <${utf16(String.fromCodePoint(codePoint))}>`);
    const blocks = [];

    for (let index = 0; index < entries.length; index += 100) {
        const block = entries.slice(index, index + 100);
        blocks.push(`${block.length} beginbfchar\n${block.join("\n")}\nendbfchar`);
    }

    return "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n" +
        "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n" +
        "/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n" +
        "1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n" +
        `${blocks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
}

async function deflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

function assemble(objects, catalog, information) {
    const parts = [];
    const offsets = [];
    let length = 0;
    const write = part => {
        const bytes = typeof part === "string" ? encoder.encode(part) : part;
        parts.push(bytes);
        length += bytes.length;
    };

    write("%PDF-1.7\n");
    // Marca el archivo como binario.
    write(HEADER);
    objects.forEach((object, index) => {
        offsets.push(length);
        write(`${index + 1} 0 obj\n`);
        if (typeof object === "string") {
            write(object);
        } else {
            write(`${object.dictionary}\nstream\n`);
            write(object.data);
            write("\nendstream");
        }
        write("\nendobj\n");
    });

    const table = length;
    write(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
    for (const offset of offsets) { write(`${String(offset).padStart(10, "0")} 00000 n \n`); }
    write(
        `trailer\n<< /Size ${objects.length + 1} /Root ${reference(catalog)} /Info ${reference(information)} >>\n` +
        `startxref\n${table}\n%%EOF\n`
    );

    const result = new Uint8Array(length);
    let position = 0;
    for (const part of parts) {
        result.set(part, position);
        position += part.length;
    }
    return result;
}
