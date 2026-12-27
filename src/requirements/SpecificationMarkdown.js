import { describeSelection } from "./RequirementFilters.js";
import { CODE_LINKS, groupLinks, titleOf } from "./SpecificationText.js";

/**
 * La especificación en Markdown: el proyecto, los requisitos, sus secciones y
 * sus tablas, sin nada propio de la extensión. Está pensada para editarla,
 * convertirla o entregarla a otra herramienta. Si está filtrada, lo indica bajo
 * el título.
 *
 * @param {ReturnType<typeof import("./RequirementFilters.js").filterSpecification>} specification
 * @returns {string}
 */
export function createSpecificationMarkdown(specification) {
    const { title, requirements } = specification;
    const selection = describeSelection(specification);
    const blocks = [
        heading(1, title),
        ...(selection == null ? [] : [escapeText(selection)]),
        ...requirements.flatMap(requirement => [
            heading(2, titleOf(requirement)),
            ...requirement.description.map(writeBlock),
            ...requirement.tables.flatMap(({ title: section, columns, rows }) => [
                ...(section ? [heading(3, section)] : []),
                table(columns, rows.map(({ attribute, value }) => [escapeText(attribute), writeCell(value)]))
            ]),
            ...writeLinks(requirement.links)
        ])
    ];

    return `${blocks.join("\n\n")}\n`;
}

function heading(level, text) {
    // Los `#` del final cerrarían el título y no se verían.
    return `${"#".repeat(level)} ${escapeText(text).replace(/(^|\s)(#+)$/u, "$1\\$2")}`;
}

function table(columns, rows) {
    const writeRow = cells => `| ${cells.join(" | ")} |`;

    return [writeRow(columns.map(column => escapeCell(escapeText(column)))), writeRow(columns.map(() => "---")), ...rows
        .map(cells => writeRow(cells.map(escapeCell)))].join("\n");
}

/** Las funciones con su archivo, sin la línea: cambia al editar. */
function writeLinks(links) {
    const groups = groupLinks(links);

    return groups.length === 0 ? [] : [
        heading(3, CODE_LINKS.title),
        table(CODE_LINKS.columns, groups.map(group => [
            escapeText(group.attribute),
            group.links.map(({ name, fileName, result }) =>
                `${writeCode(name)} (${escapeText(fileName)})${result == null ? "" : ` — ${escapeText(result)}`}`).join("<br>")
        ]))
    ];
}

function writeBlock(block) {
    return block.kind === "list"
        ? block.items.map(item => `- ${escapeStart(escapeText(item))}`).join("\n")
        : escapeStart(escapeText(block.text));
}

/** Markdown no admite párrafos ni listas en una celda: van en líneas con `<br>`. */
function writeCell(blocks) {
    return blocks
        .flatMap(block => block.kind === "list" ? block.items.map(item => `- ${escapeText(item)}`) : escapeText(block.text))
        .join("<br>");
}

/** @param {string} text ya preparado con `escapeText` */
function escapeCell(text) {
    return text.replaceAll("|", "\\|");
}

/** Código en línea, con más acentos graves que los que contenga. */
function writeCode(text) {
    const longest = Math.max(0, ...(text.match(/`+/gu) ?? []).map(run => run.length));
    const fence = "`".repeat(longest + 1);
    const space = text.startsWith("`") || text.endsWith("`") ? " " : "";

    return `${fence}${space}${text}${space}${fence}`;
}

/** Código entre acentos graves, o un enlace con un destino reconocible. */
const KEPT = /(?<!`)(`+)(?!`)(?:.*?[^`])\1(?!`)|\[[^[\]]*\]\((?:https?:\/\/|mailto:|\.{0,2}\/|#)[^\s()<>]*\)/gu;

/**
 * Deja el texto tal como se escribió, sin que Markdown interprete sus signos.
 * Sólo se marca lo que cambiaría al leerse, para que el archivo se pueda
 * editar con comodidad. El código y los enlaces se respetan.
 *
 * @param {string} text una sola línea
 */
function escapeText(text) {
    let result = "";
    let cursor = 0;

    for (const { index, 0: kept } of text.matchAll(KEPT)) {
        result += escapeInline(text, cursor, index) + kept;
        cursor = index + kept.length;
    }

    return result + escapeInline(text, cursor, text.length);
}

function escapeInline(text, start, end) {
    const before = index => text[index - 1] ?? " ";
    const after = index => text[index + 1] ?? " ";
    const isSpace = character => /\s/u.test(character);
    const isWord = character => /[\p{L}\p{N}]/u.test(character);
    const isSpecial = (character, index) => {
        switch (character) {
            case "\\":
                // Al final escaparía lo que sigue, como `<br>`.
                return index === text.length - 1 || /[!-/:-@[-`{-~]/u.test(after(index));
            case "`":
                return true;
            // Entre espacios, como en «a * b», no son énfasis.
            case "*":
            case "~":
                return !isSpace(before(index)) || !isSpace(after(index));
            // Dentro de una palabra, como en «n_max», tampoco.
            case "_":
                return !(isWord(before(index)) && isWord(after(index))) && !(isSpace(before(index)) && isSpace(after(index)));
            case "<":
                return /[a-z/!?]/iu.test(after(index));
            case "&":
                return /^&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/iu.test(text.slice(index));
            // Con un enlace detrás sería una imagen, y el texto no se vería.
            case "!":
                return after(index) === "[";
            // «A[1](n)» parecería un enlace.
            case "]":
                return after(index) === "(";
            default:
                return false;
        }
    };

    return Array.from({ length: end - start }, (_, offset) => {
        const index = start + offset;

        return isSpecial(text[index], index) ? `\\${text[index]}` : text[index];
    }).join("");
}

/** Un párrafo que empieza como un título, una lista o una cita dejaría de ser un párrafo. */
function escapeStart(text) {
    return text
        .replace(/^(#{1,6}(?=\s|$)|>|[-+*](?=\s|$)|-(?=[-\s]*$)|_(?=[_\s]*$)|\[(?=[ xX]\](?:\s|$)|[^\]]+\]:))/u, "\\$1")
        .replace(/^(\d{1,9})([.)])(?=\s|$)/u, "$1\\$2");
}
