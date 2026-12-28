import { isLibraryPath } from "../../ast/core/IncludeNode.js";
import { scanIncludeHeader } from "../../language/linking/IncludeHeader.js";
import { MethodLinking } from "../../language/refactoring/MethodLinking.js";
import { ENTRY_FUNCTION_NAME, isLibraryModule, LIBRARY_MODULE_NAMES, LibraryModule } from "../../standard-library/LibraryNames.js";
import { getFunctionScopes } from "../model/ProgramPaths.js";

const DiagramIncludeStatus = Object.freeze({
    /**
     * La biblioteca existe, o el archivo se encontró y no se conocen errores
     * suyos. Si otra inclusión falla, sus nombres no se revisan hasta
     * corregirla.
     */
    OK: "ok",
    /** No se encontró el archivo, o no hay una biblioteca con ese nombre. */
    MISSING: "missing",
    /** La inclusión o el archivo incluido tienen errores. */
    ERROR: "error",
    /** El documento tiene errores de sintaxis: todavía no se pudo revisar. */
    UNCHECKED: "unchecked"
});

const EMPTY = Object.freeze({
    editable: false,
    includes: Object.freeze([]),
    functions: Object.freeze([]),
    libraries: Object.freeze([]),
    linkable: Object.freeze([])
});

/**
 * Lo que el diagramador necesita saber de otros archivos: las inclusiones
 * directas del documento, con su estado, y las funciones y bibliotecas que
 * puede usar. El diagrama nunca dibuja las definiciones de otros archivos.
 * `linkable`: las funciones propias que pueden ser métodos de una estructura.
 *
 * @param {any|null} snapshot análisis del documento completo; null para un
 * fragmento, que no tiene cabecera propia
 * @param {string} sourceCode
 */
export function projectDiagramIncludes(snapshot, sourceCode) {
    if (snapshot == null) {
        return EMPTY;
    }

    const header = scanIncludeHeader(sourceCode);
    const libraries = projectLibraries(snapshot, header);

    return Object.freeze({
        editable: true,
        includes: Object.freeze(
            header.map((_, index) => projectInclude(snapshot, header, index))
        ),
        functions: projectFunctions(snapshot),
        libraries,
        linkable: projectLinkable(snapshot, libraries, sourceCode)
    });
}

/** Sin la biblioteca de memoria no hay estructuras. */
function projectLinkable({ ast, semanticModel }, libraries, sourceCode) {
    return ast == null || semanticModel == null || !libraries.includes(LibraryModule.MEMORY)
        ? EMPTY.linkable
        : Object.freeze(new MethodLinking({ ast, semanticModel, sourceCode }).describe());
}

function projectInclude(snapshot, header, index) {
    const { path } = header[index];
    const node = snapshot.ast?.includes?.[index] ?? null;
    const record = snapshot.linked?.root?.includes?.[index] ?? null;
    const message = node == null
        ? null
        : includeMessage(snapshot, node);

    return Object.freeze({
        index,
        path,
        name: path.slice(path.lastIndexOf("/") + 1) || path,
        // Una biblioteca no tiene un archivo que abrir.
        library: isLibraryPath(path),
        status: node == null
            ? uncheckedStatus(header, index)
            : includeStatus(record, message, path),
        message
    });
}

/** Una biblioteca no depende del resto del archivo para saberse correcta. */
function uncheckedStatus(header, index) {
    const { path } = header[index];

    return isLibraryModule(path) && header.findIndex(include => include.path === path) === index
        ? DiagramIncludeStatus.OK
        : DiagramIncludeStatus.UNCHECKED;
}

function includeStatus(record, message, path) {
    const library = isLibraryPath(path);

    if (library ? !isLibraryModule(path) : record?.status === "not-found") {
        return DiagramIncludeStatus.MISSING;
    }

    return message == null && (library || record?.status === "linked")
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
    // se pudo revisar: vale el motivo que se informó en la primera. Las
    // bibliotecas no dependen de eso.
    return snapshot.linked == null && !isLibraryPath(node.path.value)
        ? snapshot.diagnostics.find(diagnostic => diagnostic.phase === "link")?.message ?? null
        : null;
}

/**
 * Las bibliotecas cuyas funciones puede llamar el documento: las que incluye
 * y las que le llegan de otros archivos. Sin enlazar solo se conocen las
 * suyas.
 */
function projectLibraries({ linked }, header) {
    const visible = linked == null
        ? new Set(header.map(include => include.path))
        : linked.librariesFrom(linked.rootId);

    return Object.freeze(LIBRARY_MODULE_NAMES.filter(library => visible.has(library)));
}

/**
 * Las funciones propias llevan `file: null`; las incluidas, su archivo. De otro
 * archivo sólo se pueden llamar las que no están dentro de ninguna.
 */
function projectFunctions({ linked, ast }) {
    const statements = (linked?.ast ?? ast)?.statements ?? [];
    const functions = [];

    for (const declaration of getFunctionScopes(statements).keys()) {
        const sourceId = declaration.location?.sourceId ?? null;
        const isOwn = linked == null || sourceId == null || sourceId === linked.rootId;

        if (declaration.identifier.name === ENTRY_FUNCTION_NAME || (!isOwn && !statements.includes(declaration))) { continue; }

        functions.push(Object.freeze({
            name: declaration.identifier.name,
            parameters: Object.freeze((declaration.parameters ?? []).map(({ identifier, dimensions }) =>
                identifier.name + "[]".repeat(dimensions?.length ?? 0))),
            file: isOwn ? null : linked.sourceName(sourceId)
        }));
    }

    return Object.freeze(functions);
}
