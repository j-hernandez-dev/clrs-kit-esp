import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { scanIncludeHeader } from "../../language/linking/IncludeHeader.js";
import { ENTRY_FUNCTION_NAME } from "../../standard-library/LibraryNames.js";

export const DiagramIncludeStatus = Object.freeze({
    /**
     * El archivo se encontró y no se conocen errores suyos. Si otra inclusión
     * falla, sus nombres no se revisan hasta corregirla.
     */
    OK: "ok",
    /** No se encontró el archivo. */
    MISSING: "missing",
    /** La inclusión o el archivo incluido tienen errores. */
    ERROR: "error",
    /** El documento tiene errores de sintaxis: todavía no se pudo revisar. */
    UNCHECKED: "unchecked"
});

const EMPTY = Object.freeze({
    editable: false,
    includes: Object.freeze([]),
    functions: Object.freeze([])
});

/**
 * Lo que el diagramador necesita saber de otros archivos: las inclusiones
 * directas del documento, con su estado, y las funciones que puede llamar.
 * El diagrama nunca dibuja las definiciones de otros archivos.
 *
 * @param {any|null} snapshot análisis del documento completo; null para un
 * fragmento, que no tiene cabecera propia
 * @param {string} sourceCode
 */
export function projectDiagramIncludes(snapshot, sourceCode) {
    if (snapshot == null) {
        return EMPTY;
    }

    return Object.freeze({
        editable: true,
        includes: Object.freeze(
            scanIncludeHeader(sourceCode).map((include, index) =>
                projectInclude(snapshot, include, index))
        ),
        functions: projectFunctions(snapshot)
    });
}

function projectInclude(snapshot, include, index) {
    const node = snapshot.ast?.includes?.[index] ?? null;
    const record = snapshot.linked?.root?.includes?.[index] ?? null;
    const message = node == null
        ? null
        : includeMessage(snapshot, node);

    return Object.freeze({
        index,
        path: include.path,
        name: include.path.slice(include.path.lastIndexOf("/") + 1) || include.path,
        status: includeStatus(node, record, message),
        message
    });
}

function includeStatus(node, record, message) {
    if (node == null) {
        return DiagramIncludeStatus.UNCHECKED;
    }

    if (record?.status === "not-found") {
        return DiagramIncludeStatus.MISSING;
    }

    return message == null && record?.status === "linked"
        ? DiagramIncludeStatus.OK
        : DiagramIncludeStatus.ERROR;
}

/** Los errores de una inclusión se ubican en su ruta (ver el enlazador). */
function includeMessage(snapshot, node) {
    const location = node.path.location;
    const messages = snapshot.diagnostics
        .filter(diagnostic =>
            diagnostic.location?.startLine === location.startLine &&
            diagnostic.location.startColumn === location.startColumn)
        .map(diagnostic => diagnostic.message);

    if (messages.length > 0) {
        return messages.join("\n");
    }

    // Sin enlazar (por ejemplo, un documento sin guardar) ninguna inclusión
    // se pudo revisar: vale el motivo que se informó en la primera.
    return snapshot.linked == null
        ? snapshot.diagnostics.find(diagnostic => diagnostic.phase === "link")?.message ?? null
        : null;
}

/** Las funciones propias llevan `file: null`; las incluidas, su archivo. */
function projectFunctions(snapshot) {
    const linked = snapshot.linked;
    const statements = (linked?.ast ?? snapshot.ast)?.statements ?? [];

    return Object.freeze(
        statements
            .filter(statement =>
                statement.type === NodeTypes.FUNCTION_DECLARATION &&
                statement.identifier.name !== ENTRY_FUNCTION_NAME)
            .map(statement => {
                const sourceId = statement.location?.sourceId ?? null;

                return Object.freeze({
                    name: statement.identifier.name,
                    parameters: Object.freeze(
                        (statement.parameters ?? []).map(parameter =>
                            parameter.identifier.name + "[]".repeat(parameter.dimensions?.length ?? 0))
                    ),
                    file: linked == null || sourceId == null || sourceId === linked.rootId
                        ? null
                        : linked.sourceName(sourceId)
                });
            })
    );
}
