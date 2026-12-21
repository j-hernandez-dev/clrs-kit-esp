import {
    getSemanticCallGraph,
    SemanticCallVertexKind
} from "../../semantic/SemanticCallGraph.js";
import {
    LanguageDiagnosticSeverity
} from "./LanguageDiagnosticsService.js";
import { ENTRY_FUNCTION_NAME } from "../../standard-library/LibraryNames.js";
import {
    getStandardLibraryCapability,
    getStandardLibraryContract
} from "../../standard-library/StandardLibraryContracts.js";

export const SemanticCallDiagnosticCode =
    Object.freeze({
        UNUSED_FUNCTION:
            "CLRS_UNUSED_FUNCTION",
        DIRECT_RECURSION:
            "CLRS_DIRECT_RECURSION",
        INDIRECT_RECURSION:
            "CLRS_INDIRECT_RECURSION",
        LIBRARY_FUNCTION_SHADOWED:
            "CLRS_LIBRARY_FUNCTION_SHADOWED"
    });

const DIAGNOSTIC_PHASE = "call-graph";
const EMPTY_LIST = Object.freeze([]);

/**
 * Deriva información demostrable del grafo de llamadas sin convertirla en
 * errores de compilación ni alterar el snapshot documental.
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
            ...createUnusedDiagnostics(
                graph
            ),
            ...createRecursionDiagnostics(
                graph
            ),
            ...createShadowingDiagnostics(
                graph
            )
        ];

        return Object.freeze(diagnostics);
    }
}

/**
 * Un archivo sin `Principal` ni llamadas a funciones del usuario en su nivel
 * superior es una biblioteca: sus funciones las usan otros archivos, así que
 * no se marcan como inalcanzables. En un programa enlazado solo se revisan
 * las funciones del archivo analizado.
 */
function createUnusedDiagnostics(graph) {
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
        collectReachableVertices(graph);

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
                    `La función «${vertex.name}» no es alcanzable desde el flujo global ni desde ${ENTRY_FUNCTION_NAME}.`,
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

// En CLRS gana la función del usuario. El aviso evita que se confunda con la
// incorporada: sus llamadas, su costo y sus efectos son los de su cuerpo.
function createShadowingDiagnostics(graph) {
    return graph.vertices
        .filter(vertex =>
            vertex.kind === SemanticCallVertexKind.FUNCTION &&
            getStandardLibraryContract(vertex.name) != null)
        .map(vertex => {
            const gui = getStandardLibraryCapability(vertex.name) === "gui";
            const library = gui ? "la biblioteca GUI" : "la biblioteca estándar";

            return createDiagnostic({
                code:
                    SemanticCallDiagnosticCode
                        .LIBRARY_FUNCTION_SHADOWED,
                message:
                    `La función «${vertex.name}» oculta la función del mismo nombre de ${library}. ` +
                    `En este programa, las llamadas a «${vertex.name}» usan tu función.`,
                severity:
                    LanguageDiagnosticSeverity
                        .WARNING,
                location:
                    vertex.selectionLocation,
                data: {
                    kind: "library-shadowing",
                    functionName: vertex.name,
                    library: gui ? "gui" : "standard"
                }
            });
        });
}

function createRecursionDiagnostics(graph) {
    const diagnostics = [];

    for (
        const component
        of graph.recursiveComponents()
    ) {
        if (!component.mutual) {
            const vertex = component.vertices[0];

            diagnostics.push(
                createDiagnostic({
                    code:
                        SemanticCallDiagnosticCode
                            .DIRECT_RECURSION,
                    message:
                        `La función «${vertex.name}» se llama a sí misma: recursión directa.`,
                    severity:
                        LanguageDiagnosticSeverity
                            .INFORMATION,
                    location:
                        vertex.selectionLocation,
                    data: {
                        kind: "direct-recursion",
                        functionName:
                            vertex.name,
                        functions: [vertex.name]
                    }
                })
            );
            continue;
        }

        for (const vertex of component.vertices) {
            const related =
                component.vertices
                    .filter(
                        candidate =>
                            candidate !== vertex
                    )
                    .map(
                        candidate =>
                            candidate.name
                    );

            diagnostics.push(
                createDiagnostic({
                    code:
                        SemanticCallDiagnosticCode
                            .INDIRECT_RECURSION,
                    message:
                        `La función «${vertex.name}» participa en recursión indirecta con ${formatNames(related)}.`,
                    severity:
                        LanguageDiagnosticSeverity
                            .INFORMATION,
                    location:
                        vertex.selectionLocation,
                    data: {
                        kind:
                            "indirect-recursion",
                        functionName:
                            vertex.name,
                        functions:
                            component.vertices
                                .map(
                                    candidate =>
                                        candidate.name
                                )
                    }
                })
            );
        }
    }

    return diagnostics;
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

function collectReachableVertices(graph) {
    const roots = [
        graph.getVertex("program"),
        graph.getVertex(ENTRY_FUNCTION_NAME)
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
    data
}) {
    const diagnosticData = {
        ...data
    };

    if (Array.isArray(data.functions)) {
        diagnosticData.functions =
            Object.freeze([
                ...data.functions
            ]);
    }

    return Object.freeze({
        code,
        message,
        phase: DIAGNOSTIC_PHASE,
        severity,
        location,
        data: Object.freeze(
            diagnosticData
        )
    });
}

function formatNames(names) {
    const quoted = names.map(
        name => `«${name}»`
    );

    if (quoted.length <= 1) {
        return quoted[0] ??
            "otra función";
    }

    return (
        quoted.slice(0, -1).join(", ") +
        " y " +
        quoted.at(-1)
    );
}
