import { findCommentRanges } from "../language/SourceComments.js";
import { commentLine, readCommentLines, SourceText } from "./CommentLines.js";
import {
    capitalize,
    DEFAULT_COLUMNS,
    parseRequirementId,
    REQUIRED_LABELS,
    REQUIREMENT_LABELS,
    RequirementLabelRole,
    suggestLabel
} from "./RequirementLabels.js";
import { requirementWarning } from "./RequirementWarnings.js";

/**
 * Lee los requisitos escritos en los comentarios de bloque de un archivo:
 *
 *  - un comentario con `@id` o `@requisito` declara un requisito;
 *  - `@proyecto` da título al proyecto;
 *  - `@implementa` y `@verifica` enlazan con un requisito el código que sigue;
 *  - los demás comentarios no pertenecen a los requisitos.
 *
 * Una marca abarca su línea y las que tienen más sangría debajo. Se lee del
 * texto, sin analizar el programa, así que funciona aunque tenga errores.
 *
 * @typedef {{ kind: "paragraph", text: string } | { kind: "list", items: readonly string[] }} ValueBlock
 * @typedef {{ label: string, attribute: string, value: readonly ValueBlock[], location: object }} RequirementRow
 * @typedef {{ title: string|null, columns: readonly [string, string], rows: readonly RequirementRow[] }} RequirementTable
 *   `title` es null en la tabla de las filas sin sección, que va primero.
 * @typedef {{
 *   id: ReturnType<typeof parseRequirementId>, idText: string|null, name: string|null,
 *   description: readonly ValueBlock[], tables: readonly RequirementTable[],
 *   dependencies: readonly { id: string, location: object }[], location: object
 * }} Requirement
 *   `id` es null si falta o no es válido; `idText` conserva lo que se escribió.
 */

// Etiquetas que por sí solas convierten un comentario en uno de requisitos.
const REQUIREMENT_ANCHORS = ["id", "requisito"];
const ANCHORS = [...REQUIREMENT_ANCHORS, "proyecto", "implementa", "verifica"];

const LABEL = /^@([\p{L}\p{M}\p{N}_-]*)\s*(:?)/u;
const LIST_ITEM = /^-(?:\s+|$)/u;
// Lo que parece un identificador, esté bien escrito o no.
const ID_CANDIDATE = /(?<![\p{L}\p{N}_-])RN?F-?\d+(?![\p{L}\p{N}_-])/giu;

/**
 * @param {string} sourceCode
 * @returns {Readonly<{
 *   requirements: readonly Requirement[],
 *   projects: readonly { title: string|null, location: object }[],
 *   links: readonly { relation: "implementa"|"verifica", id: string, location: object, commentEndOffset: number }[],
 *   warnings: readonly { code: string, severity: string, message: string, location: object }[],
 *   marks: readonly { kind: "label"|"section"|"symbol"|"name"|"id", location: object }[]
 * }>}
 *   La ubicación de un enlace es la de su identificador.
 *   `marks` son los símbolos y nombres reconocidos, para colorearlos.
 */
export function readRequirementComments(sourceCode) {
    const source = String(sourceCode ?? "");
    const reader = new CommentReader(source);

    for (const comment of findCommentRanges(source)) {
        // Uno sin cerrar ya es un error léxico y abarca el resto del archivo.
        if (comment.terminated && source.slice(comment.startOffset, comment.endOffset).includes("@")) {
            reader.read(comment);
        }
    }

    return reader.result();
}

class CommentReader {
    #requirements = [];
    #projects = [];
    #links = [];
    #warnings = [];
    #marks = [];

    constructor(source) {
        this.text = new SourceText(source);
    }

    result() {
        return Object.freeze({
            requirements: Object.freeze(this.#requirements),
            projects: Object.freeze(this.#projects),
            links: Object.freeze(this.#links),
            warnings: Object.freeze(this.#warnings.sort(byPosition)),
            marks: Object.freeze(this.#marks.sort(byPosition))
        });
    }

    read(comment) {
        if (comment.kind === "line") {
            this.#readLineComment(comment);
            return;
        }

        const blocks = this.#splitBlocks(readCommentLines(this.text, comment));
        const labels = labelsOf(blocks);
        const has = names => labels.some(({ name }) => names.includes(name));

        if (has(REQUIREMENT_ANCHORS)) {
            this.#readRequirements(blocks);
        } else if (has(["proyecto"])) {
            this.#readProject(labels);
        } else {
            this.#readLinks(labels, comment);
        }
    }

    #readLineComment({ startOffset, endOffset }) {
        const line = commentLine(this.text, this.text.source.slice(startOffset + 2, endOffset), startOffset + 2);
        const name = LABEL.exec(line.text)?.[1];

        if (ANCHORS.includes(name)) {
            this.#warn("CLRS_REQUIREMENT_LINE_COMMENT", locationOf(this.text, line), { name });
        }
    }

    /** Agrupa las líneas en marcas, cada una con las que tienen más sangría. */
    #splitBlocks(lines) {
        const blocks = [];
        let owner = null;

        for (const line of lines) {
            if (owner != null && (line.text === "" || line.indent > owner.line.indent)) {
                owner.body.push(line);
                continue;
            }

            owner = null;

            if (line.text === "") {
                continue;
            }

            const block = this.#openBlock(line);
            blocks.push(block);
            owner = block.body == null ? null : block;
        }

        for (const block of blocks) {
            if (block.kind === "section") {
                block.blocks = this.#splitBlocks(block.body);
            }
        }

        return blocks;
    }

    #openBlock(line) {
        const location = locationOf(this.text, line);

        switch (line.text[0]) {
            case "@": {
                const [mark, name, colon] = LABEL.exec(line.text);
                const markLocation = this.text.locate(line.offset, line.offset + 1 + name.length);
                const inline = commentLine(this.text, line.text.slice(mark.length), line.offset + mark.length);

                return { kind: "label", line, location, markLocation, name, colon: colon !== "", inline, body: [] };
            }
            case "#":
                return { kind: "section", line, location, name: line.text.slice(1).trim(), body: [], blocks: [] };
            case "&":
                return { kind: "columns", line, location };
            default:
                return { kind: "text", line, location };
        }
    }

    #readProject(labels) {
        for (const label of labels) {
            if (label.name === "proyecto") {
                this.#mark("label", label.markLocation);
                this.#warnColon(label);
                this.#warnIndentedMarks(label);
                const title = this.#readTitle(label);
                this.#projects.push(Object.freeze({ title, location: label.location }));
            } else if (REQUIREMENT_LABELS.get(label.name)?.role === RequirementLabelRole.LINK) {
                this.#warn("CLRS_REQUIREMENT_SEPARATE_COMMENT", label.markLocation, label);
            } else if (REQUIREMENT_LABELS.has(label.name)) {
                this.#warn("CLRS_REQUIREMENT_ONLY_IN_REQUIREMENT", label.markLocation, label);
            } else {
                this.#warnUnknown(label);
            }
        }
    }

    /** Un comentario de enlaces puede ser también la documentación del código. */
    #readLinks(labels, comment) {
        for (const label of labels) {
            if (REQUIREMENT_LABELS.get(label.name)?.role === RequirementLabelRole.LINK) {
                this.#mark("label", label.markLocation);
                this.#warnColon(label);
                this.#warnIndentedMarks(label);
                const { id = null, location } = this.#readId(label) ?? {};

                if (id != null) {
                    this.#links.push(Object.freeze({
                        relation: label.name,
                        id: id.text,
                        location,
                        commentEndOffset: comment.endOffset
                    }));
                }
            } else if (!REQUIREMENT_LABELS.has(label.name)) {
                const suggestion = suggestLabel(label.name, ANCHORS);

                if (suggestion != null) {
                    this.#warn("CLRS_REQUIREMENT_UNKNOWN_LABEL", label.markLocation, { ...label, suggestion });
                }
            }
        }
    }

    #readRequirements(blocks) {
        let first = null;
        let group = [];

        for (const block of blocks) {
            if (block.kind === "label" && block.name === "id") {
                if (first != null) {
                    this.#warn("CLRS_REQUIREMENT_SECOND_ID", block.markLocation, { line: first.location.startLine });
                    this.#readRequirement(group);
                    group = [];
                }

                first ??= block;
            }

            group.push(block);
        }

        this.#readRequirement(group);
    }

    #readRequirement(blocks) {
        const state = {
            seen: new Map(),
            // Etiquetas que están, pero con una sangría que las hace texto.
            indented: new Set(),
            id: null,
            name: null,
            description: Object.freeze([]),
            dependencies: []
        };
        const general = newTable(null);
        const tables = [general];

        this.#readTable(general, blocks, tables, state);

        const labels = labelsOf(blocks);
        const anchor = labels.find(({ name }) => name === "id") ?? labels.find(({ name }) => name === "requisito");

        for (const name of REQUIRED_LABELS) {
            if (!state.seen.has(name) && !state.indented.has(name)) {
                this.#warn("CLRS_REQUIREMENT_MISSING_LABEL", anchor.location, { name });
            }
        }

        const shown = tables.filter(table => table.rows.length > 0);
        numberCriteria(shown);

        this.#requirements.push(Object.freeze({
            id: state.id?.id ?? null,
            idText: state.id?.text ?? null,
            name: state.name,
            description: state.description,
            tables: Object.freeze(shown.map(freezeTable)),
            dependencies: Object.freeze(state.dependencies),
            location: anchor.location
        }));
    }

    #readTable(table, blocks, tables, state) {
        let previous = null;

        for (const [index, block] of blocks.entries()) {
            switch (block.kind) {
                case "label":
                    this.#readLabel(table, block, isText(blocks[index + 1]), state);
                    break;
                case "columns":
                    this.#readColumns(table, block);
                    break;
                case "section":
                    this.#readSection(table, block, tables, state);
                    break;
                default:
                    // Una línea como «-----» sólo separa.
                    if (!isText(block)) {
                        continue;
                    }

                    // Un aviso por párrafo suelto, no por línea.
                    if (previous?.kind !== "text") {
                        this.#warn("CLRS_REQUIREMENT_LOOSE_TEXT", block.location, {
                            owner: previous?.kind === "label" ? `@${previous.name}` : null
                        });
                    }
            }

            previous = block;
        }
    }

    #readSection(parent, block, tables, state) {
        const title = block.name;

        if (title === "") {
            this.#warn("CLRS_REQUIREMENT_UNNAMED_SECTION", block.location);
        } else if (parent.title != null) {
            this.#warn("CLRS_REQUIREMENT_NESTED_SECTION", block.location, { title });
        }

        this.#mark("section", block.location);
        const table = newTable(title);
        tables.push(table);
        this.#readTable(table, block.blocks, tables, state);
    }

    #readColumns(table, block) {
        if (table.rows.length > 0 || table.hasColumns) {
            this.#warn("CLRS_REQUIREMENT_MISPLACED_COLUMNS", block.location);
            return;
        }

        const { text, offset } = block.line;
        const titles = text.slice(1).split("|");
        const columns = titles.map(title => capitalize(title.trim()));
        table.hasColumns = true;

        if (columns.length === 2 && columns.every(title => title !== "")) {
            const separator = offset + text.indexOf("|");
            table.columns = Object.freeze(columns);
            this.#mark("symbol", this.text.locate(offset, offset + 1));
            this.#markLine("name", commentLine(this.text, titles[0], offset + 1));
            this.#mark("symbol", this.text.locate(separator, separator + 1));
            this.#markLine("name", commentLine(this.text, titles[1], separator + 1));
        } else {
            this.#warn("CLRS_REQUIREMENT_INVALID_COLUMNS", block.location);
        }
    }

    #readLabel(table, block, followedByText, state) {
        const { name, markLocation } = block;
        const definition = REQUIREMENT_LABELS.get(name);

        if (definition == null) {
            this.#warnUnknown(block);
            return;
        }

        const { role, repeatable } = definition;

        if (role === RequirementLabelRole.PROJECT || role === RequirementLabelRole.LINK) {
            this.#warn("CLRS_REQUIREMENT_SEPARATE_COMMENT", markLocation, block);
            return;
        }

        this.#mark("label", markLocation);
        const repeated = state.seen.get(name);

        if (repeated == null) {
            state.seen.set(name, block.location.startLine);
        } else if (!repeatable) {
            this.#warn("CLRS_REQUIREMENT_REPEATED_LABEL", markLocation, { name, line: repeated });
        }

        for (const mark of this.#warnIndentedMarks(block)) {
            state.indented.add(mark);
        }

        if (name !== "extra") {
            this.#warnColon(block);
        }

        if (role === RequirementLabelRole.HEADER) {
            if (table.title != null) {
                this.#warn("CLRS_REQUIREMENT_HEADER_IN_SECTION", markLocation, block);
            }

            // Manda la primera; la repetida ya tiene su aviso.
            if (repeated == null) {
                this.#readHeader(block, followedByText, state);
            }
        } else {
            this.#readRow(table, block, state);
        }
    }

    #readHeader(block, followedByText, state) {
        if (block.name === "id") {
            state.id = this.#readId(block);
            const [, extra] = contentLines(block);

            if (extra != null) {
                this.#warn("CLRS_REQUIREMENT_LOOSE_TEXT", locationOf(this.text, extra));
            }
        } else if (block.name === "requisito") {
            state.name = this.#readTitle(block, followedByText);
        } else {
            state.description = this.#freezeValue(readValue(valueLines(block)));

            if (state.description.length === 0) {
                this.#warnEmpty(block, followedByText);
            }
        }
    }

    #readRow(table, block, state) {
        const isExtra = block.name === "extra";
        // Lo que sigue a `@extra:` es el nombre del atributo, no su valor.
        const isNamed = isExtra && block.colon && block.inline.text !== "";
        const attribute = isNamed ? capitalize(block.inline.text) : REQUIREMENT_LABELS.get(block.name).title;
        const value = readValue(isNamed ? block.body : valueLines(block));

        if (isNamed) {
            this.#markLine("name", block.inline);
        } else if (isExtra) {
            this.#warn("CLRS_REQUIREMENT_UNNAMED_EXTRA", block.location);
        }

        // Una fila vacía se omite: puede ser una plantilla por completar.
        if (value.length === 0) {
            if (isNamed) {
                this.#warn("CLRS_REQUIREMENT_EMPTY_EXTRA", block.location, { attribute });
            }

            return;
        }

        if (block.name === "dependencias") {
            state.dependencies.push(...this.#readDependencies(value));
        }

        table.rows.push({ label: block.name, attribute, value: this.#freezeValue(value), location: block.location });
    }

    /** Cada elemento nombra al menos un requisito y puede llevar una nota. */
    #readDependencies(value) {
        const dependencies = [];

        for (const lines of value.flatMap(block => block.items)) {
            const candidates = lines.flatMap(line => [...line.text.matchAll(ID_CANDIDATE)].map(match => ({
                text: match[0],
                location: this.text.locate(
                    line.offset + match.index, line.offset + match.index + match[0].length
                )
            })));

            if (candidates.length === 0) {
                this.#warnInvalidId(joinLines(lines), locationOf(this.text, lines[0]));
            }

            for (const { text, location } of candidates) {
                if (parseRequirementId(text) == null) {
                    this.#warnInvalidId(text, location);
                } else {
                    this.#mark("id", location);
                    dependencies.push(Object.freeze({ id: text, location }));
                }
            }
        }

        return dependencies;
    }

    /** @returns {{ id: ReturnType<typeof parseRequirementId>, text: string, location: object }|null} */
    #readId(block) {
        const [line] = contentLines(block);

        if (line == null) {
            this.#warnEmpty(block);
            return null;
        }

        const id = parseRequirementId(line.text);
        const location = locationOf(this.text, line);

        if (id == null) {
            this.#warnInvalidId(line.text, location);
        } else {
            this.#mark("id", location);
        }

        return { id, text: line.text, location };
    }

    #readTitle(block, followedByText = false) {
        const title = joinLines(contentLines(block));

        if (title === "") {
            this.#warnEmpty(block, followedByText);
            return null;
        }

        return title;
    }

    /** Avisa de las marcas que la sangría convierte en texto de otra. */
    #warnIndentedMarks(block) {
        const names = [];
        const lines = block.body.filter(({ text }) => text !== "");
        // Dentro de una sección mal sangrada basta con avisar de ella.
        let section = null;

        for (const [index, line] of lines.entries()) {
            const isInSection = section != null && line.indent > section.indent;
            const isLabel = isIndentedLabel(line.text);

            section = isInSection ? section : isIndentedSection(line, lines[index + 1]) ? line : null;

            if (isLabel) {
                names.push(LABEL.exec(line.text)[1]);
            }

            if (!isInSection && (isLabel || section != null)) {
                this.#warn("CLRS_REQUIREMENT_INDENTED_MARK", locationOf(this.text, line), {
                    mark: isLabel ? `@${names.at(-1)}` : line.text,
                    owner: `@${block.name}`
                });
            }
        }

        return names;
    }

    /** El texto que sigue sin sangría ya tiene un aviso, que explica el vacío. */
    #warnEmpty(block, followedByText = false) {
        if (!followedByText) {
            this.#warn("CLRS_REQUIREMENT_EMPTY_LABEL", block.location, block);
        }
    }

    #warnColon(block) {
        if (block.colon) {
            this.#warn("CLRS_REQUIREMENT_LABEL_COLON", block.markLocation, block);
        }
    }

    #warnUnknown(block) {
        if (block.name === "") {
            this.#warn("CLRS_REQUIREMENT_UNNAMED_LABEL", block.location);
        } else {
            this.#warn("CLRS_REQUIREMENT_UNKNOWN_LABEL", block.markLocation, {
                ...block, suggestion: suggestLabel(block.name)
            });
        }
    }

    #warnInvalidId(text, location) {
        this.#warn("CLRS_REQUIREMENT_INVALID_ID", location, { text });
    }

    #warn(code, location, data) {
        this.#warnings.push(requirementWarning(code, location, data));
    }

    #mark(kind, location) {
        this.#marks.push(Object.freeze({ kind, location }));
    }

    #markLine(kind, line) {
        this.#mark(kind, locationOf(this.text, line));
    }

    #freezeValue(value) {
        for (const { dash } of value.flatMap(({ items }) => items.map(([line]) => line))) {
            if (dash != null) {
                this.#mark("symbol", this.text.locate(dash, dash + 1));
            }
        }

        return Object.freeze(value.map(({ kind, items }) => Object.freeze(kind === "list"
            ? { kind, items: Object.freeze(items.map(joinLines)) }
            : { kind, text: joinLines(items[0]) })));
    }
}

/** @returns {object[]} las etiquetas de los bloques y de sus secciones */
function labelsOf(blocks) {
    return blocks.flatMap(block =>
        block.kind === "section" ? labelsOf(block.blocks) : block.kind === "label" ? [block] : []);
}

function valueLines({ inline, body }) {
    return inline.text === "" ? body : [inline, ...body];
}

/** Las líneas de un valor breve, que no admite otras marcas como texto. */
function contentLines(block) {
    return valueLines(block).filter(({ text }) => text !== "" && !isIndentedLabel(text));
}

/**
 * Separa un valor en párrafos y listas. Las líneas seguidas forman un mismo
 * párrafo; un elemento continúa en las líneas con más sangría que su guion.
 *
 * @returns {{ kind: "paragraph"|"list", items: import("./CommentLines.js").CommentLine[][] }[]}
 */
function readValue(lines) {
    const blocks = [];
    let current = null;
    let itemIndent = 0;

    for (const line of lines) {
        const dash = LIST_ITEM.exec(line.text)?.[0];

        if (line.text === "") {
            current = current?.kind === "list" ? current : null;
        } else if (dash != null) {
            if (current?.kind !== "list") {
                current = { kind: "list", items: [] };
                blocks.push(current);
            }

            current.items.push([{
                ...line, text: line.text.slice(dash.length), offset: line.offset + dash.length, dash: line.offset
            }]);
            itemIndent = line.indent;
        } else if (current?.kind === "list" && line.indent > itemIndent) {
            current.items.at(-1).push(line);
        } else {
            if (current?.kind !== "paragraph") {
                current = { kind: "paragraph", items: [[]] };
                blocks.push(current);
            }

            current.items[0].push(line);
        }
    }

    return blocks
        .map(({ kind, items }) => ({ kind, items: items.filter(item => joinLines(item) !== "") }))
        .filter(({ items }) => items.length > 0);
}

function joinLines(lines) {
    return lines.map(({ text }) => text).join(" ").trim();
}

function newTable(title) {
    return { title, columns: DEFAULT_COLUMNS, hasColumns: false, rows: [] };
}

function freezeTable({ title, columns, rows }) {
    return Object.freeze({ title, columns, rows: Object.freeze(rows.map(Object.freeze)) });
}

/** Numera los criterios en el orden en que los muestra la ficha. */
function numberCriteria(tables) {
    const criteria = tables.flatMap(({ rows }) => rows).filter(({ label }) => label === "criterio");

    criteria.forEach((row, index) => {
        row.attribute = `CA-${String(index + 1).padStart(2, "0")}`;
    });
}

function isText(block) {
    return block?.kind === "text" && /[\p{L}\p{N}]/u.test(block.line.text);
}

/** Una etiqueta del kit al comienzo de una línea que se lee como texto. */
function isIndentedLabel(text) {
    return REQUIREMENT_LABELS.has(LABEL.exec(text)?.[1]);
}

/** Un `#` con filas debajo: el título es libre, pero lo que contiene lo delata. */
function isIndentedSection(line, next) {
    return line.text.startsWith("#") && next != null && next.indent > line.indent &&
        (next.text.startsWith("&") || isIndentedLabel(next.text));
}

function byPosition({ location: left }, { location: right }) {
    return left.startLine - right.startLine || left.startColumn - right.startColumn;
}

function locationOf(text, line) {
    return text.locate(line.offset, line.offset + line.text.length);
}
