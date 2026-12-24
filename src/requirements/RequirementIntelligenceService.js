import { findRequirementContext } from "./RequirementCompletionContext.js";
import {
    REQUIREMENT_LABELS,
    RequirementLabelRole,
    RequirementValueForm,
    SUGGESTED_SECTIONS
} from "./RequirementLabels.js";

const { HEADER, ROW, PROJECT, LINK } = RequirementLabelRole;
const MAX_ID = 999;

/**
 * Ayuda para escribir los comentarios de requisitos: autocompletado, texto al
 * pasar el cursor y navegación entre identificadores.
 *
 * Las posiciones son desplazamientos del texto. `document` tiene la forma de
 * `RequirementDocument` (ver `RequirementProjectService`).
 *
 * @typedef {{
 *   kind: "label"|"section"|"value"|"id", label: string, detail: string, documentation: string,
 *   insertText: string, startOffset: number, endOffset: number, suggestNext: boolean,
 *   reindent: { startOffset: number, endOffset: number, newText: string }|null
 * }} RequirementCompletion
 *   `insertText` es un fragmento de VS Code, con `$1` y `${1:texto}`.
 *   Con `suggestNext`, al texto insertado le sigue un espacio que hay que
 *   escribir, para que el editor abra la lista de lo que sigue.
 */
export class RequirementIntelligenceService {
    #projects;

    /** @param {{ projectService: import("./RequirementProjectService.js").RequirementProjectService }} options */
    constructor({ projectService }) {
        this.#projects = projectService;
    }

    /**
     * @param {object} document
     * @param {number} offset
     * @param {{ isExplicit?: boolean }} [options]
     *   sin `isExplicit`, una línea vacía no ofrece nada: se está sangrando.
     * @returns {Promise<RequirementCompletion[]>}
     */
    async getCompletions(document, offset, { isExplicit = true } = {}) {
        const context = findRequirementContext(document.sourceCode, offset);

        if (context == null || (context.isBlank && !isExplicit)) {
            return [];
        }

        const { startOffset, endOffset, reindent = null } = context;
        const items = context.kind === "mark"
            ? markCompletions(context)
            : context.kind === "value"
                ? valueCompletions(context)
                : idCompletions(context, await this.#projects.load(document));

        return items.map(item => ({
            documentation: "", suggestNext: false, ...item, startOffset, endOffset, reindent
        }));
    }

    /**
     * La etiqueta o el requisito que hay en esa posición.
     *
     * @returns {Promise<{ kind: "label", name: string, title: string, help: string, values: readonly string[], location: object }
     *   | { kind: "requirement", requirement: object, declarations: number, location: object }|null>}
     */
    async getHover(document, position) {
        const mark = this.#findMark(document, position);

        if (mark?.kind === "label") {
            const name = mark.text.slice(1);
            const { title, help, values } = REQUIREMENT_LABELS.get(name);

            return { kind: "label", name, title, help, values, location: mark.location };
        }

        if (mark?.kind !== "id") {
            return null;
        }

        const declarations = declarationsOf(await this.#projects.load(document), mark.text);

        return declarations.length === 0 ? null : {
            kind: "requirement", requirement: declarations[0], declarations: declarations.length, location: mark.location
        };
    }

    /** Dónde se declara el identificador de esa posición. */
    async getDefinitions(document, position) {
        const mark = this.#findMark(document, position);

        return mark?.kind !== "id"
            ? []
            : declarationsOf(await this.#projects.load(document), mark.text).map(({ location }) => location);
    }

    /** Dónde se usa: dependencias de otros requisitos y enlaces del código. */
    async getReferences(document, position, { includeDeclaration = false } = {}) {
        const mark = this.#findMark(document, position);

        if (mark?.kind !== "id") {
            return [];
        }

        const project = await this.#projects.load(document);
        const declarations = declarationsOf(project, mark.text);
        const [declaration] = declarations;

        return [
            ...(includeDeclaration ? declarations.map(({ location }) => location) : []),
            ...project.requirements.flatMap(({ dependencies }) =>
                dependencies.filter(({ id }) => id === mark.text).map(({ location }) => location)),
            // Las declaraciones repetidas comparten los enlaces.
            ...[...declaration?.implementations ?? [], ...declaration?.verifications ?? []].map(link => link.idLocation)
        ];
    }

    /** @param {{ line: number, column: number }} position desde 1 */
    #findMark(document, { line, column }) {
        const mark = this.#projects.read(document).comments.marks.find(({ location }) =>
            location.startLine === line && location.startColumn <= column && column <= location.endColumn + 1);

        return mark == null ? null : {
            ...mark,
            text: document.sourceCode.split(/\r\n?|\n/u)[line - 1]
                .slice(mark.location.startColumn - 1, mark.location.endColumn)
        };
    }
}

function declarationsOf(project, id) {
    return project.requirements.filter(requirement => requirement.id?.text === id);
}

function markCompletions(context) {
    const { typed, labels, isInSection, acceptsColumns, sections, linePrefix, hasTextAfter } = context;
    const has = role => labels.some(name => REQUIREMENT_LABELS.get(name)?.role === role);
    const isRequirement = labels.includes("id") || labels.includes("requisito");
    const items = [];

    if (typed === "" || typed.startsWith("@")) {
        const offered = [...REQUIREMENT_LABELS].filter(([name, { role, repeatable }]) => {
            if (labels.includes(name) && !repeatable) {
                return false;
            }

            if (isRequirement) {
                return role === ROW || (role === HEADER && !isInSection);
            }

            // La primera etiqueta decide de qué trata el comentario.
            return has(LINK) ? role === LINK : !has(PROJECT) && (name === "id" || [LINK, PROJECT].includes(role));
        });

        // Al empezar, `@id` escribe las tres etiquetas obligatorias.
        items.push(...offered.map(([name, definition]) => labelCompletion(name, definition, {
            linePrefix, hasTextAfter, isNew: name === "id" && !isRequirement
        })));
    }

    if (!isRequirement) {
        return items;
    }

    if (typed === "" || typed.startsWith("#")) {
        items.push(...SUGGESTED_SECTIONS.filter(title => !sections.includes(title)).map(title => ({
            kind: "section",
            label: `#${title}`,
            detail: "Título sugerido",
            documentation: "Empieza una tabla con ese título. Es sólo una sugerencia: puedes escribir cualquier otro.",
            insertText: hasTextAfter ? `#${title}` : `#${title}${below(linePrefix)}`
        })));
    }

    if ((typed === "" || typed === "&") && acceptsColumns) {
        items.push({
            kind: "section",
            label: "&Atributo | Valor",
            detail: "Encabezados de la tabla",
            documentation: "Son opcionales y van antes de las filas. Sin ellos se usa `Atributo | Valor`.",
            insertText: "&${1:Atributo} | ${2:Valor}"
        });
    }

    return items;
}

function labelCompletion(name, { title, form, help, values }, { linePrefix, hasTextAfter, isNew }) {
    const expectsId = ["id", "implementa", "verifica", "dependencias"].includes(name);
    const suggestNext = !hasTextAfter && (expectsId || values.length > 0);
    const space = suggestNext ? "" : " ";
    const next = below(linePrefix);
    let insertText = `@${name}`;

    if (name === "extra") {
        insertText += hasTextAfter ? ":" : `:\${1:Nombre}${next}\${2:Valor}`;
    } else if (!hasTextAfter) {
        insertText += {
            [RequirementValueForm.LINE]: space,
            [RequirementValueForm.TEXT]: next,
            [RequirementValueForm.LIST]: `${next}-${space}`
        }[form];
    }

    if (isNew && !hasTextAfter) {
        const line = `\n${continuation(linePrefix)}`;
        insertText = `@id$1${line}@requisito \${2:Nombre}${line}@descripcion${next}\${3:Texto}`;
    }

    return {
        kind: "label",
        label: name === "extra" ? "@extra:" : `@${name}`,
        detail: isNew ? "Nuevo requisito" : title,
        documentation: help,
        insertText,
        suggestNext
    };
}

function valueCompletions({ label }) {
    return (REQUIREMENT_LABELS.get(label)?.values ?? []).map(value => ({
        kind: "value", label: value, detail: REQUIREMENT_LABELS.get(label).title, insertText: value
    }));
}

function idCompletions({ label, ids }, project) {
    const known = project.requirements.filter(({ id }) => id != null);

    if (label === "id") {
        // El siguiente número de cada tipo.
        return [["RF", "Requisito funcional"], ["RNF", "Requisito no funcional"]].flatMap(([prefix, detail]) => {
            const next = Math.max(0, ...known.filter(({ id }) => id.prefix === prefix).map(({ id }) => id.number)) + 1;
            const text = `${prefix}-${String(next).padStart(3, "0")}`;

            return next > MAX_ID ? [] : [{ kind: "id", label: text, detail, insertText: text }];
        });
    }

    const offered = new Map(known
        .filter(({ id }) => !ids.includes(id.text))
        .map(requirement => [requirement.id.text, requirement]));

    return [...offered].map(([id, { name, fileName }]) => ({
        kind: "id", label: id, detail: name ?? "", documentation: fileName, insertText: id
    }));
}

/**
 * Una línea nueva dentro de la marca. VS Code repite los espacios iniciales de
 * la línea, pero no el `*` del margen ni lo que le sigue.
 */
function below(linePrefix) {
    const prefix = continuation(linePrefix);

    return `\n${prefix}${prefix === "" ? "\t" : "    "}`;
}

function continuation(linePrefix) {
    return /^\s*\*\s*$/u.test(linePrefix) ? linePrefix.trimStart() : "";
}
