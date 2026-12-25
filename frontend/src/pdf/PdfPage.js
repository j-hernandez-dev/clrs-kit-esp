import { StandardFont } from "./StandardFont.js";

/** Radio de un cuarto de círculo aproximado con una curva de Bézier. */
const ARC = 0.5523;

/**
 * Una página. Las coordenadas parten de la esquina superior izquierda y
 * están en puntos; los colores son `[rojo, verde, azul]` de 0 a 255.
 */
export class PdfPage {
    #document;

    #operations = [];

    #links = [];

    constructor(document) {
        this.#document = document;
    }

    get content() {
        return this.#operations.join("\n");
    }

    /** @returns {readonly { name: string, box: number[] }[]} */
    get links() {
        return this.#links;
    }

    /** Hace de ese rectángulo un enlace al destino con ese nombre. */
    link(name, { x, y, width, height }) {
        this.#links.push({
            name, box: [number(x), this.#vertical(y + height), number(x + width), this.#vertical(y)]
        });
    }

    /** Pone nombre a esa altura de la página, para enlazarla. */
    destination(name, y) {
        this.#document.addDestination(name, this, this.#vertical(y));
    }

    /** Dibuja glifos desde `x`, con la línea base en `y`. */
    glyphs(font, codePoints, { x, y, size, color, vertical = false }) {
        const { name, used } = this.#document.font(font);
        const codes = codePoints.map(codePoint => {
            const glyph = font.glyph(codePoint);
            used.set(glyph, codePoint);
            return glyph.toString(16).toUpperCase().padStart(font instanceof StandardFont ? 2 : 4, "0");
        });
        const direction = vertical ? "0 1 -1 0" : "1 0 0 1";

        this.#write(`BT /${name} ${number(size)} Tf ${fill(color)} ` +
            `${direction} ${number(x)} ${this.#vertical(y)} Tm <${codes.join("")}> Tj ET`);
    }

    /** Agrupa lo que dibuja `draw` bajo el texto que un lector debe leer. */
    describe(text, draw) {
        let encoded = "";
        for (let index = 0; index < text.length; index += 1) {
            encoded += text.charCodeAt(index).toString(16).padStart(4, "0");
        }
        this.#write(`/Span << /ActualText <FEFF${encoded}> >> BDC`);
        draw();
        this.#write("EMC");
    }

    rectangle({ x, y, width, height, radius = 0, fill: background, stroke, lineWidth = 0.75 }) {
        const r = Math.min(radius, width / 2, height / 2);
        const right = x + width;
        const bottom = y + height;
        const k = r * (1 - ARC);

        this.path([
            ["M", x + r, y], ["L", right - r, y], ["C", right - k, y, right, y + k, right, y + r],
            ["L", right, bottom - r], ["C", right, bottom - k, right - k, bottom, right - r, bottom],
            ["L", x + r, bottom], ["C", x + k, bottom, x, bottom - k, x, bottom - r],
            ["L", x, y + r], ["C", x, y + k, x + k, y, x + r, y], ["Z"]
        ], { fill: background, stroke, lineWidth });
    }

    line(x1, y1, x2, y2, { color, lineWidth = 0.75 }) {
        this.path([["M", x1, y1], ["L", x2, y2]], { stroke: color, lineWidth });
    }

    /** @param {[string, ...number[]][]} commands Sólo M, L, C y Z, en coordenadas de la página. */
    path(commands, { fill: background, stroke, lineWidth = 0.75, clip }) {
        const operators = { M: "m", L: "l", C: "c", Z: "h" };
        const points = values => values.map((value, index) =>
            index % 2 === 0 ? number(value) : this.#vertical(value));
        const outline = commands.map(([command, ...values]) => [...points(values), operators[command]].join(" "));
        const window = clip == null ? "" :
            `${number(clip.x)} ${this.#vertical(clip.y + clip.height)} ${number(clip.width)} ${number(clip.height)} re W n `;
        const paint = background != null && stroke != null ? "B" : background != null ? "f" : "S";

        this.#write(`q ${window}${background == null ? "" : `${fill(background)} `}` +
            `${stroke == null ? "" : `${color(stroke)} RG ${number(lineWidth)} w 1 J 1 j `}${outline.join(" ")} ${paint} Q`);
    }

    image(image, { x, y, width, height }) {
        this.#write(`q ${number(width)} 0 0 ${number(height)} ${number(x)} ${this.#vertical(y + height)} cm ` +
            `/${this.#document.image(image)} Do Q`);
    }

    #vertical(value) {
        return number(this.#document.height - value);
    }

    #write(operation) {
        this.#operations.push(operation);
    }
}

function fill(value) {
    return `${color(value)} rg`;
}

function color(channels) {
    return channels.map(channel => number(channel / 255)).join(" ");
}

function number(value) {
    return String(Math.round(value * 1000) / 1000);
}
