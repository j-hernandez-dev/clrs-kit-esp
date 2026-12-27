import { REQUIREMENT_LABELS } from "../../src/requirements/RequirementLabels.js";
import { pick } from "./RandomPrograms.js";

/**
 * Requisitos al azar, como datos y como el comentario que los escribe: con `*` en
 * el margen o sin él, cualquier sangría, tabulaciones, CRLF, valores junto a su
 * etiqueta o debajo, y textos con los signos que usan las demás marcas.
 */

const WORDS = [
    "ordenar", "la", "lista", "según", "n", "≤", "*fuerte*", "a:b", "(uno)", "«dos»", "x_1", "A[1]", "50%", "RF-001",
    "https://a.b/c", "|", "`código`", "1.", "#1", "ñandú", "C#", "/", "a@b.es", "2)", "<b>", "&amp;", "😀"
];
const REPEATED = ["criterio", "extra"];
const ROWS = [
    "version", "estado", "responsable", "prioridad", "justificacion", "precondiciones", "entradas", "salidas", "fuente", "metodo",
    "dependencias", ...REPEATED, ...REPEATED
];

/** Un texto que no se confunde con otra marca al empezar una línea. */
const canStartLine = text => !/^(?:-|@|\*|\/|#(?!1))/u.test(text);

/**
 * @param {() => number} random
 * @param {string} id
 * @returns {{ source: string, expected: object }} `expected` es lo que debe leerse del comentario
 */
export function createRequirementSheet(random, id) {
    return new Sheet(random).create(id);
}

class Sheet {
    #lines = [];
    #used = new Set();
    #criteria = 0;

    constructor(random) {
        this.random = random;
        this.unit = pick(random, ["    ", "  ", "\t"]);
    }

    create(id) {
        const name = this.#text(5);
        const description = this.#value();

        this.#write(0, `#id ${id}`);
        this.#write(0, `#requisito ${name}`);
        this.#writeValue(0, "#descripcion", description);

        const tables = [this.#table(null, 0), ...Array.from({ length: this.#below(4) }, () => this.#table(this.#text(3), 1))];

        return { source: this.#comment(), expected: { id, name, description, tables: tables.filter(({ rows }) => rows.length > 0) } };
    }

    #chance(probability) { return this.random() < probability; }
    #below(limit) { return Math.floor(this.random() * limit); }

    #text(maximum = 7) {
        for (;;) {
            const text = Array.from({ length: 1 + this.#below(maximum) }, () => pick(this.random, WORDS)).join(" ");

            if (canStartLine(text)) { return text; }
        }
    }

    #name() {
        return this.#text(3).replaceAll(":", " ").replace(/\s+/gu, " ").trim();
    }

    /** Párrafos y listas; dos listas seguidas serían la misma. */
    #value() {
        const isLong = this.#chance(0.4);

        return Array.from({ length: isLong ? 1 + this.#below(3) : 1 }, () => isLong && this.#chance(0.5)
            ? { kind: "list", items: Array.from({ length: 1 + this.#below(3) }, () => this.#text()) }
            : { kind: "paragraph", text: this.#text(isLong ? 14 : 7) }
        ).filter(({ kind }, index, blocks) => kind !== "list" || blocks[index - 1]?.kind !== "list");
    }

    #table(title, depth) {
        const columns = title != null && this.#chance(0.4) ? [this.#name(), this.#name()] : null;

        if (title != null) { this.#write(0, `#titulo ${title}`); }
        if (columns != null) { this.#write(this.#below(2), `#cabecera ${columns.join(this.#chance(0.3) ? " : " : ":")}`); }

        const rows = Array.from({ length: this.#below(5) }, () => pick(this.random, ROWS))
            .filter(label => REPEATED.includes(label) || !this.#used.has(label) && this.#used.add(label))
            .map(label => this.#row(label, depth));

        return { title, columns: (columns ?? ["Atributo", "Valor"]).map(capitalize), rows };
    }

    #row(label, depth) {
        const value = label === "dependencias"
            ? [{ kind: "list", items: Array.from({ length: 1 + this.#below(3) }, (_, index) => `RF-00${index + 1} con una nota`) }]
            : this.#value();
        const name = label === "extra" ? this.#name() : null;

        this.#writeValue(depth, name == null ? `#${label}` : `#extra ${name}:`, value);

        return {
            label, value, attribute: name != null ? capitalize(name)
                : label === "criterio" ? `CA-${String(this.#criteria += 1).padStart(2, "0")}` : REQUIREMENT_LABELS.get(label).title
        };
    }

    #writeValue(depth, mark, [first, ...others]) {
        const isInline = first.kind === "paragraph" && this.#chance(0.6);

        this.#write(depth, isInline ? `${mark} ${first.text}` : mark);
        (isInline ? others : [first, ...others]).forEach((block, index) => {
            // Sólo una línea en blanco separa dos párrafos.
            if (block.kind === "paragraph" && (index > 0 || isInline)) { this.#lines.push(""); }
            if (block.kind === "paragraph") { this.#writeText(depth + 1, block.text); }
            else { block.items.forEach(item => this.#writeText(depth + 1, item, "- ")); }
        });
    }

    /** Un texto largo, repartido en varias líneas; las de una lista siguen con más sangría que su guion. */
    #writeText(depth, text, dash = "") {
        let line = dash;

        for (const word of text.split(" ")) {
            if (line !== dash && canStartLine(word) && word !== "|" && this.#chance(0.2)) {
                this.#write(depth, line);
                line = dash === "" ? word : `  ${word}`;
            } else {
                line += line === dash ? word : ` ${word}`;
            }
        }
        this.#write(depth, line);
    }

    #write(depth, text) {
        if (this.#chance(0.08) && /^#(?!1)/u.test(text)) { this.#lines.push(""); }
        this.#lines.push(this.unit.repeat(depth) + text);
    }

    #comment() {
        const margin = pick(this.random, ["", "", "    ", "\t"]);
        const hasStars = this.#chance(0.4);
        const lines = this.#lines.map(line => hasStars ? `${margin} * ${line}`.trimEnd() : line === "" ? "" : margin + line);

        return [`${margin}${hasStars ? "/**" : "/*"}`, ...lines, `${margin}${hasStars ? " */" : "*/"}`, ""]
            .join(this.#chance(0.3) ? "\r\n" : "\n");
    }
}

function capitalize(text) {
    const [first] = text;

    return first.toLocaleUpperCase("es") + text.slice(first.length);
}
