import { findCommentRanges } from "../language/SourceComments.js";
import { commentLine, readCommentLines, SourceText } from "../language/CommentLines.js";
import {
    capitalize,
    DEFAULT_COLUMNS,
    isRequirementMark,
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
 *  - un comentario con `#id` o `#requisito` declara un requisito;
 *  - `#proyecto` da título al proyecto;
 *  - `#implementa` y `#verifica` enlazan con un requisito el código que sigue;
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

// «#1» es un número, no una etiqueta.
const LABEL = /^#(?!\p{N})([\p{L}\p{M}\p{N}_-]*)\s*(:?)/u;
// `@` es de las pruebas; una etiqueta de requisito con ese símbolo es un descuido.
const WRONG_SYMBOL = /^@([a-z]+)(?![\p{L}\p{N}_-])/u;
const TITLE = "titulo";
const COLUMNS = "cabecera";
const LIST_ITEM = /^-(?:\s+|$)/u;
// Lo que parece un identificador, esté bien escrito o no.
const ID_CANDIDATE = /(?<![\p{L}\p{N}_-])RN?F-?\d+(?![\p{L}\p{N}_-])/giu;

/**
 * @param {string} sourceCode
 * @returns {Readonly<{
 *   requirements: readonly Requirement[],
 *   projects: readonly { title: string|null, location: object }[],
 *   links: readonly { relation: "implementa"|"verifica", id: string, result: string|null, location: object,
 *     commentEndOffset: number }[],
 *   warnings: readonly { code: string, severity: string, message: string, location: object }[],
 *   marks: readonly { kind: "label"|"section"|"symbol"|"name"|"id"|"result", location: object }[]
 * }>}
 *   La ubicación de un enlace es la de su identificador.
 *   `marks` son los símbolos y nombres reconocidos, para colorearlos.
 */
export function readRequirementComments(sourceCode) {
    const source = String(sourceCode ?? "");
    const reader = new CommentReader(source);

    for (const comment of findCommentRanges(source)) {
        // Uno sin cerrar ya es un error léxico y abarca el resto del archivo.
        if (comment.terminated && /[#@]/u.test(source.slice(comment.startOffset, comment.endOffset))) {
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

        const blocks = this.#splitBlocks(readCommentLines(this.text, comment, isRequirementMark));
        const labels = labelsOf(blocks);
        const has = names => labels.some(({ name }) => names.includes(name));

        if (has(REQUIREMENT_ANCHORS)) {
            this.#readRequirements(blocks);
        } else if (has(["proyecto"])) {
            this.#readProject(labels);
        } else {
            this.#readLinks(labels, comment);
            const misspelled = blocks.find(({ intended }) => ANCHORS.includes(intended));

            // Basta con el primero: el resto del comentario sigue la misma regla.
            if (misspelled != null) {
                this.#warnWrongSymbol(misspelled);
            }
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
            if (owner != null && (line.text === "" || line.indent > owner.line.indent || isOwnColumns(line, owner))) {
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
        const label = LABEL.exec(line.text);

        if (label != null) {
            const [mark, name, colon] = label;
            const markLocation = this.text.locate(line.offset, line.offset + 1 + name.length);
            const inline = commentLine(this.text, line.text.slice(mark.length), line.offset + mark.length);

            const block = { line, location, markLocation, name, colon: colon !== "", inline };

            return name === TITLE ? { ...block, kind: "section", body: [], blocks: [] }
                : name === COLUMNS ? { ...block, kind: "columns" }
                    : { ...block, kind: "label", body: [] };
        }

        const intended = WRONG_SYMBOL.exec(line.text)?.[1];

        return { kind: "text", line, location, intended: REQUIREMENT_LABELS.has(intended) ? intended : null };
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
                const { id = null, result = null, location } = this.#readLink(label) ?? {};

                if (id != null) {
                    this.#links.push(Object.freeze({
                        relation: label.name,
                        id: id.text,
                        result,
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

        // Escrita antes de su título no es de ninguna tabla.
        if (general.columnsAt != null && general.rows.length === 0) {
            this.#warn("CLRS_REQUIREMENT_MISPLACED_COLUMNS", general.columnsAt);
        }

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
                    if (block.intended != null) {
                        this.#warnWrongSymbol(block);
                        break;
                    }

                    // Una línea como «-----» sólo separa.
                    if (!isText(block)) {
                        continue;
                    }

                    // Un aviso por párrafo suelto, no por línea.
                    if (previous?.kind !== "text") {
                        this.#warn("CLRS_REQUIREMENT_LOOSE_TEXT", block.location, {
                            owner: previous?.kind === "label" ? `#${previous.name}` : null
                        });
                    }
            }

            previous = block;
        }
    }

    #readSection(parent, block, tables, state) {
        const title = block.inline.text;

        this.#mark("label", block.markLocation);
        this.#warnColon(block);

        if (title === "") {
            this.#warn("CLRS_REQUIREMENT_UNNAMED_SECTION", block.location);
        } else {
            this.#markLine("section", block.inline);

            if (parent.title != null) {
                this.#warn("CLRS_REQUIREMENT_NESTED_SECTION", block.location, { title });
            }
        }

        const table = newTable(title);
        tables.push(table);
        this.#readTable(table, block.blocks, tables, state);
    }

    #readColumns(table, block) {
        this.#mark("label", block.markLocation);
        this.#warnColon(block);

        if (table.rows.length > 0 || table.columnsAt != null) {
            this.#warn("CLRS_REQUIREMENT_MISPLACED_COLUMNS", block.location);
            return;
        }

        const titles = this.#splitAtColons(block.inline);
        table.columnsAt = block.location;

        if (titles.length === 2 && titles.every(({ text }) => text !== "")) {
            table.columns = Object.freeze(titles.map(({ text }) => capitalize(text)));
            this.#markPair(titles[0], titles[1]);
        } else {
            this.#warn("CLRS_REQUIREMENT_INVALID_COLUMNS", block.location);
        }
    }

    /** Las partes de una línea separadas por dos puntos; con `limit`, la última conserva los demás. */
    #splitAtColons({ text, offset }, limit = Infinity) {
        const parts = [];
        let start = 0;

        while (parts.length + 1 < limit && text.includes(":", start)) {
            const colon = text.indexOf(":", start);
            parts.push(commentLine(this.text, text.slice(start, colon), offset + start));
            start = colon + 1;
        }

        return [...parts, { ...commentLine(this.text, text.slice(start), offset + start), colon: offset + start - 1 }];
    }

    /** Dos nombres y los dos puntos que los separan. */
    #markPair(first, second, kind = "name") {
        this.#markLine("name", first);
        this.#mark("symbol", this.text.locate(second.colon, second.colon + 1));

        if (kind != null) {
            this.#markLine(kind, second);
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

        this.#warnColon(block);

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
        // En `#extra` va primero el nombre del atributo y, tras los dos puntos, su valor.
        const [named, inlineValue] = isExtra ? this.#splitAtColons(block.inline, 2) : [];
        const isNamed = isExtra && named.text !== "";
        const attribute = isNamed ? capitalize(named.text) : REQUIREMENT_LABELS.get(block.name).title;
        const value = readValue(isExtra
            ? [...(inlineValue == null || inlineValue.text === "" ? [] : [inlineValue]), ...block.body]
            : valueLines(block));

        if (isNamed && inlineValue != null) {
            this.#markPair(named, inlineValue, null);
        } else if (isNamed) {
            this.#markLine("name", named);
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

    /** El identificador de un enlace y, en `#verifica`, el resultado que sigue a los dos puntos. */
    #readLink(block) {
        const [line] = contentLines(block);
        // Sólo se separa lo que sigue a un identificador completo.
        const [, idText, gap, rest] = /^(RN?F-\d{3})(\s*:\s*|\s*,\s*|\s+)(.*)$/u.exec(line?.text ?? "") ?? [];

        if (idText == null) {
            return this.#readId(block);
        }

        return {
            ...this.#readId(block, { ...line, text: idText }),
            result: rest === "" ? null : this.#readResult(block.name, idText, gap,
                commentLine(this.text, rest, line.offset + idText.length + gap.length))
        };
    }

    /** Es texto libre, como el valor de una fila. Sin los dos puntos no se sabe si lo es. */
    #readResult(name, id, gap, word) {
        const [other] = word.text.match(ID_CANDIDATE) ?? [];
        const colon = gap.indexOf(":");
        const problem = colon < 0 ? (other == null ? "RESULT_COLON" : "SECOND_LINK")
            : name === "verifica" ? null : "RESULT_IN_IMPLEMENTATION";

        if (problem != null) {
            this.#warn(`CLRS_REQUIREMENT_${problem}`, locationOf(this.text, word), { name, id, text: other ?? word.text });
            return null;
        }

        const offset = word.offset - gap.length + colon;
        this.#mark("symbol", this.text.locate(offset, offset + 1));
        this.#markLine("result", word);

        return word.text;
    }

    /** @returns {{ id: ReturnType<typeof parseRequirementId>, text: string, location: object }|null} */
    #readId(block, line = contentLines(block)[0]) {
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

        for (const line of lines) {
            const isInSection = section != null &&
                (line.indent > section.indent || (line.indent === section.indent && labelName(line) === COLUMNS));
            const isLabel = isIndentedLabel(line.text);

            section = isInSection ? section : isLabel && labelName(line) === TITLE ? line : null;

            if (isLabel) {
                names.push(labelName(line));
            }

            if (!isInSection && isLabel) {
                this.#warn("CLRS_REQUIREMENT_INDENTED_MARK", locationOf(this.text, line), {
                    mark: `#${names.at(-1)}`,
                    owner: `#${block.name}`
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

    #warnWrongSymbol({ intended, line }) {
        this.#warn("CLRS_REQUIREMENT_WRONG_SYMBOL", this.text.locate(line.offset, line.offset + 1 + intended.length), {
            name: intended
        });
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
 * @returns {{ kind: "paragraph"|"list", items: import("../language/CommentLines.js").CommentLine[][] }[]}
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
    return { title, columns: DEFAULT_COLUMNS, columnsAt: null, rows: [] };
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

/** La cabecera va a la altura del título de su tabla, y es suya. */
function isOwnColumns(line, owner) {
    return owner.kind === "section" && labelName(line) === COLUMNS && line.indent === owner.line.indent;
}

function labelName({ text }) {
    return LABEL.exec(text)?.[1] ?? null;
}

function byPosition({ location: left }, { location: right }) {
    return left.startLine - right.startLine || left.startColumn - right.startColumn;
}

function locationOf(text, line) {
    return text.locate(line.offset, line.offset + line.text.length);
}
