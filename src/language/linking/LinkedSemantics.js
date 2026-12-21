import { IncludeError } from "../../errors/IncludeError.js";
import { SemanticError } from "../../errors/SemanticError.js";
import { SemanticAnalyzer } from "../../semantic/SemanticAnalyzer.js";

/**
 * Análisis semántico de un programa enlazado, visto desde su archivo.
 *
 * Cada archivo usa sus nombres y los de lo que incluye. Los errores que
 * están en un archivo incluido se informan en la línea `incluir` del archivo
 * analizado por la que se llegó a él, con su ubicación real como relacionada.
 *
 * Si el enlace falló, solo se informan sus errores: los semánticos podrían
 * ser consecuencia de un archivo que falta, igual que un error de sintaxis
 * detiene el análisis de un solo archivo. El modelo se construye de todos
 * modos para que el editor pueda navegar.
 *
 * @param {import("./ProgramLinker.js").LinkedProgram} linked
 * @param {{ semanticAnalyzer?: SemanticAnalyzer }} [options]
 */
export function analyzeLinkedSemantics(linked, { semanticAnalyzer = new SemanticAnalyzer() } = {}) {
    if (linked.ast == null) {
        return createResult(null, linked.errors);
    }

    const { model, errors } = semanticAnalyzer.collect(
        linked.ast,
        { linkage: linked }
    );

    return createResult(
        model,
        linked.errors.length > 0
            ? linked.errors
            : surfaceLinkedErrors(linked, errors)
    );
}

/**
 * Deja en el archivo analizado los errores de sus archivos incluidos,
 * agrupados por la inclusión por la que se llegó a cada uno.
 *
 * @param {import("./ProgramLinker.js").LinkedProgram} linked
 * @param {ReadonlyArray<import("../../errors/LanguageError.js").LanguageError>} errors
 */
export function surfaceLinkedErrors(linked, errors) {
    const surfaced = [];
    const byEntry = new Map();

    for (const error of errors) {
        const unit =
            error.location?.sourceId ??
            error.sourceId ??
            linked.rootId;
        const entry = unit === linked.rootId
            ? null
            : linked.entryOf(unit);

        if (entry == null) {
            surfaced.push(error);
            continue;
        }

        const grouped = byEntry.get(entry) ?? [];

        grouped.push(error);
        byEntry.set(entry, grouped);
    }

    for (const [entry, grouped] of byEntry) {
        const record = linked.root.includes.find(item => item.node === entry);

        surfaced.push(
            IncludeError.inIncludedFile(
                entry.path,
                grouped,
                record?.targetId ?? null
            )
        );
    }

    return surfaced.sort(byLocation);
}

function createResult(semanticModel, errors) {
    const sorted = Object.freeze([...errors].sort(byLocation));

    return Object.freeze({
        ok: sorted.length === 0 && semanticModel != null,
        semanticModel,
        errors: sorted,
        /** Un solo error para quien necesita lanzar, o null. */
        toError() {
            if (sorted.length === 0) {
                return null;
            }

            if (sorted.length === 1) {
                return sorted[0];
            }

            return sorted.every(error => error instanceof IncludeError)
                ? IncludeError.aggregate(sorted)
                : SemanticError.aggregate(sorted);
        }
    });
}

function byLocation(left, right) {
    return (
        (left.location?.startLine ?? 0) - (right.location?.startLine ?? 0) ||
        (left.location?.startColumn ?? 0) - (right.location?.startColumn ?? 0)
    );
}
