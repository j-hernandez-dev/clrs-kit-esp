import { CODE_LINKS, describeSelection, groupLinks, NO_ID, NO_NAME } from "../../../../src/api/shared/requirements.js";
import { PdfComposer } from "../../pdf/PdfComposer.js";
import { backdrop, gap, indent } from "../../pdf/PdfLayout.js";
import { BLUE, BODY, MUTED, NOTE, PANEL, style, VIOLET, WIDTH } from "../../pdf/PdfStyle.js";
import { TextFont } from "../../pdf/TextShaper.js";
import { countAll, countRequirements, describeContents } from "../SpecificationText.js";

const { REGULAR, BOLD, CODE } = TextFont;
const TITLE_PADDING = 12;

/**
 * La especificación de requisitos en el formato PDF de la extensión. La base
 * común está en `frontend/src/pdf/`. Si está filtrada, la portada lo indica.
 *
 * @param {{
 *   specification: ReturnType<typeof import("../../../../src/requirements/RequirementFilters.js").filterSpecification>,
 *   product: { name: string, version: string }, icon: object,
 *   fonts: Map<string, import("../../pdf/TrueTypeFont.js").TrueTypeFont>,
 *   rasterize?: (character: string, style: object) => object|null, created?: Date
 * }} input
 * @returns {Promise<Uint8Array>}
 */
export async function createSpecificationPdf(input) {
    return new SpecificationComposer(input).create();
}

class SpecificationComposer extends PdfComposer {

    constructor({ specification, ...options }) {
        super({
            ...options,
            documentType: "Especificación de requisitos",
            context: [specification.title, countAll(specification)]
        });
        this.specification = specification;
    }

    create() {
        const { title, requirements, fileCount, filtering } = this.specification;

        return this.save([
            ...this.cover({
                eyebrow: "ESPECIFICACIÓN DE REQUISITOS",
                title,
                summary: describeSelection(this.specification) ?? "Requisitos declarados en los comentarios del proyecto.",
                facts: [
                    ["Requisitos", filtering == null ? String(requirements.length) : `${requirements.length} de ${filtering.total}`],
                    ["Funcionales", String(countRequirements(requirements, "Funcional"))],
                    ["No funcionales", String(countRequirements(requirements, "No funcional"))],
                    ["Archivos", String(fileCount)],
                    ...this.productFacts()
                ]
            }),
            ...requirements.flatMap(requirement => this.requirement(requirement))
        ], {
            title: `Especificación de requisitos: ${title}`,
            subject: describeContents(this.specification)
        });
    }

    requirement({ id, type, name, fileName, description, tables, links }) {
        this.restartHeadings();

        return [
            ...this.requirementTitle({ id, type, name, fileName }),
            ...this.value(description, WIDTH),
            ...tables.flatMap(({ title, columns, rows }) => [
                ...(title ? this.heading(title) : [gap(10, { keep: true })]),
                ...this.table(columns, rows.map(({ attribute, value }) => ({
                    name: attribute, content: width => this.value(value, width)
                })))
            ]),
            ...this.codeLinks(links)
        ];
    }

    /** Entre el título del documento y los de sus apartados. */
    requirementTitle({ id, type, name, fileName }) {
        const width = WIDTH - 2 * TITLE_PADDING;
        const title = style(BOLD, 15);
        const rows = [
            gap(8, { keep: true }),
            { ...this.labels((type ?? "Identificador no válido").toUpperCase(), style(BOLD, 7.5, BLUE), fileName, NOTE, width, 13), keep: true },
            ...this.text([
                { text: id ?? NO_ID, style: { ...title, color: BLUE } },
                { text: `  ${name ?? NO_NAME}` }
            ], title, { width, leading: 1.3, keep: true }),
            gap(8, { keep: true })
        ];

        return [
            gap(26, { keep: true }),
            ...backdrop(indent(rows, TITLE_PADDING), (page, x, y, height) => {
                // Un poco más alto que la fila: así no se ven cortes entre fondos.
                page.rectangle({ x: x + 3, y, width: WIDTH - 3, height: height + 0.3, fill: PANEL });
                page.rectangle({ x, y, width: 3, height: height + 0.3, fill: VIOLET });
            }),
            gap(10, { keep: true })
        ];
    }

    /** Las funciones que cumplen o comprueban el requisito, sin su línea: cambia al editar. */
    codeLinks(links) {
        const groups = groupLinks(links);

        return groups.length === 0 ? [] : [
            ...this.heading(CODE_LINKS.title),
            ...this.table(CODE_LINKS.columns, groups.map(group => ({
                name: group.attribute,
                content: width => group.links.flatMap(({ name, fileName }) => this.text([
                    { text: name, style: style(CODE, 9) }, { text: `   ${fileName}`, style: style(REGULAR, 8.5, MUTED) }
                ], BODY, { width }))
            })))
        ];
    }

    /** Los párrafos y listas de un valor. */
    value(blocks, width) {
        return blocks.flatMap((block, index) => [
            ...(index > 0 ? [gap(3)] : []),
            ...(block.kind === "list" ? this.bullets(block.items, width) : this.text(block.text, BODY, { width }))
        ]);
    }
}
