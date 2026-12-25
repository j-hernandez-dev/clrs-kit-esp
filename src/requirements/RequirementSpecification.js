/**
 * Un proyecto de requisitos listo para presentarse, en la ventana o en un
 * archivo exportado: textos ya resueltos y datos simples.
 *
 * `target` es la posición de un destino en `locations`. La ventana sólo recibe
 * ese número, así que nunca pide abrir una ruta.
 *
 * @typedef {{ fileName: string, line: number, target: number }} Place
 * @typedef {Place & {
 *   relation: "implementa"|"verifica", name: string, result: string|null
 * }} SpecificationLink
 *   `name` es la función o, fuera de ellas, la línea de código; `result`, lo que se escribió en `#verifica`.
 * @typedef {Place & {
 *   key: string, id: string|null, type: string|null, name: string|null,
 *   description: readonly import("./RequirementCommentReader.js").ValueBlock[],
 *   tables: readonly {
 *     title: string|null, columns: readonly [string, string],
 *     rows: readonly { label: string, attribute: string, value: readonly object[] }[]
 *   }[],
 *   links: readonly SpecificationLink[]
 * }} SpecificationRequirement `key` identifica la ficha aunque se repita su identificador.
 * @typedef {{
 *   title: string, isDeclared: boolean, isPartial: boolean, fileCount: number, unreadable: readonly string[],
 *   conflicts: readonly (Place & { title: string|null })[],
 *   warnings: readonly (Place & { severity: string, message: string })[],
 *   requirements: readonly SpecificationRequirement[]
 * }} RequirementSpecification
 *
 * @param {ReturnType<typeof import("./RequirementProject.js").createRequirementProject>} project
 * @returns {{ specification: RequirementSpecification, locations: readonly object[] }}
 */
export function createRequirementSpecification(project) {
    const locations = [];
    const fileNames = new Map(project.files.map(({ sourceId, name }) => [sourceId, name]));
    const placeOf = location => ({
        fileName: fileNames.get(location.sourceId ?? null) ?? "",
        line: location.startLine,
        target: locations.push(location) - 1
    });
    const linksOf = (relation, links) => links.map(({ functionName, code, result, location }) => ({
        relation, name: functionName ?? code, result, ...placeOf(location)
    }));
    const repeated = new Map();

    const requirements = project.requirements.map(requirement => {
        const { idText: id, name, description, tables, implementations, verifications, location } = requirement;
        const count = (repeated.get(id) ?? 0) + 1;
        repeated.set(id, count);

        return {
            key: count === 1 ? id ?? "" : `${id ?? ""}#${count}`,
            id,
            type: requirement.id?.type ?? null,
            name,
            ...placeOf(location),
            description,
            tables: tables.map(({ title, columns, rows }) => ({
                title, columns, rows: rows.map(({ label, attribute, value }) => ({ label, attribute, value }))
            })),
            links: [...linksOf("implementa", implementations), ...linksOf("verifica", verifications)]
        };
    });

    return {
        specification: {
            title: project.title,
            isDeclared: project.isDeclared,
            isPartial: project.isPartial,
            fileCount: project.files.length,
            unreadable: project.unreadable,
            conflicts: project.conflicts.map(({ title, location }) => ({ title, ...placeOf(location) })),
            warnings: project.warnings.map(({ severity, message, location }) => ({ severity, message, ...placeOf(location) })),
            requirements
        },
        locations
    };
}
