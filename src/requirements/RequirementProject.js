import { requirementWarning } from "./RequirementWarnings.js";

/**
 * Reúne los requisitos de los archivos de un proyecto, los ordena y resuelve
 * sus enlaces. No lee nada: recibe los archivos ya leídos.
 *
 * @typedef {{
 *   sourceId: string|null, name: string, source: import("./RequirementSource.js").RequirementSource
 * }} RequirementFile `name` es la ruta respecto de la carpeta del proyecto.
 * @typedef {{
 *   fileName: string, functionName: string|null, code: string, result: string|null,
 *   location: object, idLocation: object
 * }} CodeLink `location` es la del código; `idLocation`, la del identificador en el comentario.
 *   `result` es el que se escribió en `#verifica`: nada lo comprueba.
 * @typedef {import("./RequirementCommentReader.js").Requirement & {
 *   fileName: string, implementations: readonly CodeLink[], verifications: readonly CodeLink[],
 *   dependencies: readonly { id: string, exists: boolean, location: object }[]
 * }} ProjectRequirement
 *
 * Las ubicaciones llevan `sourceId`, como las del AST de varios archivos.
 */

const TYPE_ORDER = Object.freeze({ RF: 0, RNF: 1 });

/**
 * @param {{
 *   title: string, root?: string|null, isDeclared?: boolean, files: readonly RequirementFile[],
 *   declarations?: readonly { file: RequirementFile, title: string|null, location: object }[],
 *   unreadable?: readonly string[], isPartial?: boolean
 * }} input
 *   `declarations` son los `#proyecto` de la carpeta raíz; más de uno es un conflicto.
 */
export function createRequirementProject({
    title, root = null, isDeclared = false, files, declarations = [], unreadable = [], isPartial = false
}) {
    const warnings = files.flatMap(file => file.source.comments.warnings.map(warning => inFile(file, warning)));
    const conflicts = declarations.length > 1 ? declarations : [];
    let requirements = [];

    if (conflicts.length > 0) {
        // No se sabe de qué proyecto es cada requisito: no se cruzan.
        warnings.push(...conflictErrors(conflicts));
    } else {
        requirements = files.flatMap(file => file.source.comments.requirements.map(requirement => ({
            ...inFile(file, requirement), file, implementations: [], verifications: []
        })));
        requirements.sort(compareRequirements);

        const byId = groupById(requirements);
        warnings.push(
            ...duplicateWarnings(byId),
            ...resolveDependencies(requirements, byId, isDeclared),
            ...resolveLinks(files, byId, isDeclared)
        );
    }

    return Object.freeze({
        title,
        root,
        isDeclared,
        files: Object.freeze(files.map(({ sourceId, name }) => Object.freeze({ sourceId, name }))),
        requirements: Object.freeze(requirements.map(freezeRequirement)),
        conflicts: Object.freeze(conflicts.map(({ file, title: declared, location }) => Object.freeze({
            title: declared, fileName: file.name, location: locationIn(file, location)
        }))),
        warnings: Object.freeze(warnings),
        unreadable: Object.freeze([...unreadable]),
        isPartial
    });
}

/** Primero los funcionales, por número; al final, los que no tienen un identificador válido. */
function compareRequirements({ id: left }, { id: right }) {
    if (left == null || right == null) {
        return Number(left == null) - Number(right == null);
    }

    return TYPE_ORDER[left.prefix] - TYPE_ORDER[right.prefix] || left.number - right.number;
}

function groupById(requirements) {
    const groups = new Map();

    for (const requirement of requirements) {
        if (requirement.id != null) {
            const id = requirement.id.text;
            groups.set(id, [...groups.get(id) ?? [], requirement]);
        }
    }

    return groups;
}

function duplicateWarnings(byId) {
    return [...byId].flatMap(([id, group]) => group.length < 2 ? [] : group.map((requirement, index) => {
        const other = group[index === 0 ? 1 : 0];

        return requirementWarning("CLRS_REQUIREMENT_DUPLICATE_ID", requirement.location, {
            id, place: placeOf(other.file, other.location, requirement.file)
        }, [{ message: `Aquí también se declara «${id}».`, location: other.location }]);
    }));
}

function conflictErrors(declarations) {
    return declarations.map(({ file, location }, index) => {
        const other = declarations[index === 0 ? 1 : 0];
        const otherLocation = locationIn(other.file, other.location);

        return requirementWarning("CLRS_REQUIREMENT_PROJECT_CONFLICT", locationIn(file, location), {
            place: placeOf(other.file, other.location, file)
        }, [{ message: "Aquí se declara otro proyecto.", location: otherLocation }]);
    });
}

function resolveDependencies(requirements, byId, isDeclared) {
    const warnings = [];

    for (const requirement of requirements) {
        const dependencies = new Map();

        for (const { id, location } of requirement.dependencies) {
            const dependency = { id, exists: byId.has(id), location: locationIn(requirement.file, location) };

            if (!dependency.exists) {
                warnings.push(unknownId(dependency, isDeclared));
            }

            if (!dependencies.has(id)) {
                dependencies.set(id, Object.freeze(dependency));
            }
        }

        requirement.dependencies = Object.freeze([...dependencies.values()]);
    }

    return warnings;
}

function resolveLinks(files, byId, isDeclared) {
    const warnings = [];

    for (const file of files) {
        for (const { relation, id, result, location, commentEndOffset } of file.source.comments.links) {
            const target = file.source.locateTarget(commentEndOffset);
            const linkLocation = locationIn(file, location);

            if (target == null) {
                warnings.push(requirementWarning("CLRS_REQUIREMENT_LINK_WITHOUT_CODE", linkLocation, { name: relation }));
            }

            if (!byId.has(id)) {
                warnings.push(unknownId({ id, location: linkLocation }, isDeclared));
            } else if (target != null) {
                const link = Object.freeze({ fileName: file.name, ...inFile(file, target), result, idLocation: linkLocation });

                for (const requirement of byId.get(id)) {
                    addLink(relation === "implementa" ? requirement.implementations : requirement.verifications, link);
                }
            }
        }
    }

    return warnings;
}

/** Dos etiquetas iguales sobre la misma línea son un solo enlace. */
function addLink(links, link) {
    const isSame = ({ location }) =>
        location.sourceId === link.location.sourceId && location.startLine === link.location.startLine;

    if (!links.some(isSame)) {
        links.push(link);
    }
}

function unknownId({ id, location }, isDeclared) {
    return requirementWarning("CLRS_REQUIREMENT_UNKNOWN_ID", location, { id, isDeclared });
}

function placeOf(file, { startLine }, from) {
    return file === from ? `la línea ${startLine}` : `${file.name}, línea ${startLine}`;
}

function inFile(file, item) {
    return { ...item, location: locationIn(file, item.location) };
}

function locationIn({ sourceId }, location) {
    return sourceId == null ? location : Object.freeze({ ...location, sourceId });
}

function freezeRequirement({ file, implementations, verifications, tables, ...requirement }) {
    return Object.freeze({
        ...requirement,
        fileName: file.name,
        tables: Object.freeze(tables.map(table => Object.freeze({
            ...table, rows: Object.freeze(table.rows.map(row => Object.freeze(inFile(file, row))))
        }))),
        implementations: Object.freeze(implementations),
        verifications: Object.freeze(verifications)
    });
}
