import {
    getSemanticCallGraph,
    SemanticCallVertexKind
} from "../../semantic/SemanticCallGraph.js";
import {
    LanguageDiagnosticSeverity
} from "./LanguageDiagnosticsService.js";
import { isCasesFunction, isTestFile, isTestFunction } from "../../standard-library/testing/TestConventions.js";
import { NodeTypes } from "../../ast/core/NodeTypes.js";
import {
    ENTRY_FUNCTION_NAME,
    LibraryModule,
    isLibraryModule,
    isLibraryType,
    libraryModuleOf
} from "../../standard-library/LibraryNames.js";

export const SemanticCallDiagnosticCode =
    Object.freeze({
        UNUSED_FUNCTION:
            "CLRS_UNUSED_FUNCTION",
        LIBRARY_FUNCTION_SHADOWED:
            "CLRS_LIBRARY_FUNCTION_SHADOWED",
        UNUSED_LIBRARY:
            "CLRS_UNUSED_LIBRARY"
    });

const DIAGNOSTIC_PHASE = "call-graph";
const EMPTY_LIST = Object.freeze([]);

/**
 * Deriva información demostrable de un programa sin errores sin convertirla en
 * errores de compilación ni alterar el snapshot documental. La recursión no
 * se avisa: es una técnica normal y no hay nada que corregir.
 */
export class SemanticCallDiagnosticsService {

    diagnose(snapshot) {
        if (
            snapshot?.ok !== true ||
            snapshot.semanticModel == null
        ) {
            return EMPTY_LIST;
        }

        const graph =
            getSemanticCallGraph(snapshot);
        const diagnostics = [
            ...createUnusedLibraryDiagnostics(
                snapshot
            ),
            ...createUnusedDiagnostics(
                graph,
                isTestFile(snapshot.sourcePath)
            ),
            ...createShadowingDiagnostics(
                graph,
                snapshot.semanticModel
            )
        ];

        return Object.freeze(diagnostics);
    }
}

/**
 * Las bibliotecas que incluye el documento y de las que no usa nada. Un
 * archivo que solo declara funciones y variables no se revisa: otros archivos
 * pueden incluirlo y usar las bibliotecas a través de él.
 */
function createUnusedLibraryDiagnostics({ ast, semanticModel }) {
    if (!ast.statements.some(isProgramStatement)) {
        return EMPTY_LIST;
    }

    const rootSource = semanticModel.linkage?.rootId ?? null;
    const isOwn = ({ node }) =>
        rootSource == null ||
        node.location?.sourceId === rootSource;
    const used = new Set(
        semanticModel.references
            .filter(isOwn)
            .map(({ symbol }) => symbol.library)
    );

    const { dereferences = [], fieldAccesses = [], methodCalls = [] } = semanticModel.valueTypes ?? {};

    // `*p`, `p.campo` y `p.Metodo()` son de la biblioteca de memoria, aunque no nombren nada de ella.
    if ([...dereferences, ...fieldAccesses, ...methodCalls].some(isOwn)) {
        used.add(LibraryModule.MEMORY);
    }

    return ast.includes
        .filter(({ path }) =>
            isLibraryModule(path.value) &&
            !used.has(path.value))
        .map(({ path, location }) =>
            createDiagnostic({
                code:
                    SemanticCallDiagnosticCode
                        .UNUSED_LIBRARY,
                message:
                    `Este archivo no usa ninguna función de «${path.value}».` +
                    (path.value === LibraryModule.GUI
                        ? " Al ejecutarlo se prepara GTK de todos modos."
                        : ""),
                severity:
                    LanguageDiagnosticSeverity
                        .HINT,
                location,
                data: {
                    kind: "unused-library",
                    library: path.value
                },
                unnecessary: true
            })
        );
}

function isProgramStatement(statement) {
    return statement.type === NodeTypes.FUNCTION_DECLARATION
        ? statement.identifier.name === ENTRY_FUNCTION_NAME
        : statement.type !== NodeTypes.ASSIGNMENT;
}

/**
 * Un archivo sin `Principal` ni llamadas a funciones del usuario en su nivel
 * superior es una biblioteca: sus funciones las usan otros archivos, así que
 * no se marcan como inalcanzables. En un programa enlazado solo se revisan
 * las funciones del archivo analizado. En un archivo de pruebas, las pruebas
 * y las funciones que les dan datos se ejecutan sin que nadie las llame.
 */
function createUnusedDiagnostics(graph, isTests) {
    const program = graph.getVertex("program");
    const rootSource = program?.location?.sourceId ?? null;
    const inRoot = location =>
        rootSource == null ||
        location?.sourceId == null ||
        location.sourceId === rootSource;

    if (!hasEntryPoint(graph, program, inRoot)) {
        return EMPTY_LIST;
    }

    const reachable =
        collectReachableVertices(
            graph,
            isTests
                ? graph.vertices.filter(({ name }) =>
                    isTestFunction(name) || isCasesFunction(name))
                : EMPTY_LIST
        );

    return graph.vertices
        .filter(
            vertex =>
                vertex.kind ===
                    SemanticCallVertexKind
                        .FUNCTION &&
                inRoot(vertex.location) &&
                !reachable.has(vertex.id)
        )
        .map(vertex =>
            createDiagnostic({
                code:
                    SemanticCallDiagnosticCode
                        .UNUSED_FUNCTION,
                message:
                    `${vertex.symbol.method == null ? "La función" : "El método"} «${vertex.name}» no es alcanzable desde el flujo global ni desde ${ENTRY_FUNCTION_NAME}.`,
                severity:
                    LanguageDiagnosticSeverity
                        .HINT,
                location:
                    vertex.selectionLocation,
                data: {
                    kind: "unused-function",
                    functionName: vertex.name
                }
            })
        );
}

// Gana la función del usuario, pero solo en los archivos que la ven. El aviso
// evita que se confunda con la de la biblioteca: sus llamadas, su costo y sus
// efectos son los de su cuerpo. Sin incluir la biblioteca no se oculta nada.
function createShadowingDiagnostics(graph, semanticModel) {
    const { linkage } = semanticModel;
    const libraries = semanticModel.librariesFrom();

    return graph.vertices
        .filter(vertex =>
            vertex.kind === SemanticCallVertexKind.FUNCTION &&
            libraries.has(libraryModuleOf(vertex.name)))
        .map(vertex => {
            const { name, selectionLocation } = vertex;
            const library = libraryModuleOf(name);
            const hidden = isLibraryType(name) ? "el tipo" : "la función";
            const file = graph.isLocal(selectionLocation)
                ? null
                : linkage.sourceName(selectionLocation.sourceId);

            return createDiagnostic({
                code:
                    SemanticCallDiagnosticCode
                        .LIBRARY_FUNCTION_SHADOWED,
                message: file == null
                    ? `La función «${name}» oculta ${hidden} del mismo nombre de «${library}». ` +
                        `En este archivo y en los que lo incluyan, las llamadas a «${name}» usan tu función.`
                    : `La función «${name}» de «${file}» oculta ${hidden} del mismo nombre de «${library}». ` +
                        `En este archivo, las llamadas a «${name}» usan la de «${file}».`,
                severity:
                    LanguageDiagnosticSeverity
                        .WARNING,
                // La de un archivo incluido se avisa donde se incluye.
                location: file == null
                    ? selectionLocation
                    : linkage.entryOf(selectionLocation.sourceId).path.location,
                data: {
                    kind: "library-shadowing",
                    functionName: name,
                    library
                },
                related: file == null
                    ? null
                    : [{ message: `Aquí se declara «${name}».`, location: selectionLocation }]
            });
        });
}

function hasEntryPoint(graph, program, inRoot) {
    const entry = graph.getVertex(ENTRY_FUNCTION_NAME);

    if (
        entry?.kind === SemanticCallVertexKind.FUNCTION &&
        inRoot(entry.location)
    ) {
        return true;
    }

    return program != null && graph.outgoing(program.id).some(
        edge =>
            inRoot(edge.location) &&
            graph.getVertex(edge.callee)?.kind ===
                SemanticCallVertexKind.FUNCTION
    );
}

function collectReachableVertices(graph, entries) {
    const roots = [
        graph.getVertex("program"),
        graph.getVertex(ENTRY_FUNCTION_NAME),
        ...entries
    ].filter(Boolean);
    const reachable = new Set();
    const pending = [...roots];

    while (pending.length > 0) {
        const vertex = pending.shift();

        if (reachable.has(vertex.id)) {
            continue;
        }

        reachable.add(vertex.id);

        for (
            const edge
            of graph.outgoing(vertex.id)
        ) {
            const target =
                graph.getVertex(edge.callee);

            if (
                target != null &&
                !reachable.has(target.id)
            ) {
                pending.push(target);
            }
        }
    }

    return reachable;
}

function createDiagnostic({
    code,
    message,
    severity,
    location,
    data,
    related = null,
    unnecessary = false
}) {
    return Object.freeze({
        code,
        message,
        phase: DIAGNOSTIC_PHASE,
        severity,
        location,
        data: Object.freeze({ ...data }),
        ...(related == null ? {} : { related: Object.freeze(related) }),
        // Código que se puede quitar: el editor lo muestra atenuado.
        ...(unnecessary ? { unnecessary } : {})
    });
}
