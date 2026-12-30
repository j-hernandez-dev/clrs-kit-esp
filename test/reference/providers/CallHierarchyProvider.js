import { getSemanticCallGraph, SemanticCallVertexKind } from "../../../src/api/host/language.js";
import { resolveVSCodeLocation, toLanguagePosition } from "../../../extension/adapters/VSCodeLocations.js";
import { DocumentProvider } from "./DocumentProvider.js";

/** Adapta el grafo semántico compartido a la jerarquía nativa de llamadas. */
export class CLRSCallHierarchyProvider extends DocumentProvider {
    /** La consulta y la función de cada elemento que se entregó a VS Code. */
    #origins = new WeakMap();
    #lastSession = null;

    prepareCallHierarchy(document, position, token = null) {
        return token?.isCancellationRequested ? null : this.respond(document, null, snapshot => {
            if (snapshot.semanticModel == null) {
                return null;
            }

            const graph = getSemanticCallGraph(snapshot);
            const cursor = toLanguagePosition(position);
            const call = graph.findCallAt(cursor);
            const vertex = call == null ? graph.findVertexAt(cursor) : graph.getVertex(call.callee);

            if (vertex == null) {
                return null;
            }

            this.#lastSession = Object.freeze({ document, graph });

            return this.#createItem(this.#lastSession, vertex);
        });
    }

    provideCallHierarchyIncomingCalls(item, token = null) {
        return this.#provideCalls(item, token, ({ graph }, vertex) => graph.incoming(vertex), "caller",
            this.vscode.CallHierarchyIncomingCall);
    }

    provideCallHierarchyOutgoingCalls(item, token = null) {
        return this.#provideCalls(item, token, ({ graph }, vertex) => graph.outgoing(vertex), "callee",
            this.vscode.CallHierarchyOutgoingCall);
    }

    dispose() {
        super.dispose();
        this.#lastSession = null;
    }

    /** Una entrada por función, con todas sus llamadas. */
    #provideCalls(item, token, edgesOf, end, Call) {
        if (this.disposed || item == null || token?.isCancellationRequested) {
            return [];
        }

        try {
            const { session, vertex } = this.#originOf(item) ?? {};

            return vertex == null ? [] : [...Map.groupBy(edgesOf(session, vertex), edge => edge[end])].map(([id, edges]) =>
                new Call(
                    this.#createItem(session, session.graph.getVertex(id)),
                    // Las llamadas están en el archivo de quien llama.
                    edges.map(({ location }) => resolveVSCodeLocation(this.vscode, session.document, location).range)
                ));
        } catch (error) {
            this.report(error);
            return [];
        }
    }

    /**
     * Un elemento de un archivo incluido pertenece a la consulta del documento
     * desde el que se abrió la jerarquía. Una copia se busca por su nombre.
     */
    #originOf(item) {
        const known = this.#origins.get(item);
        const session = this.#lastSession;

        if (known != null || session?.document.uri.toString() !== item.uri?.toString()) {
            return known ?? null;
        }

        return {
            session,
            vertex: session.graph.getVertex(item.name) ??
                session.graph.vertices.find(({ displayName }) => displayName === item.name) ?? null
        };
    }

    /** El elemento apunta al archivo donde está la función, incluido o no. */
    #createItem(session, vertex) {
        const { CallHierarchyItem, SymbolKind } = this.vscode;
        const { uri, range } = resolveVSCodeLocation(this.vscode, session.document, vertex.location);
        const item = new CallHierarchyItem(
            vertex.kind === SemanticCallVertexKind.FUNCTION ? SymbolKind.Function : SymbolKind.Module,
            vertex.displayName,
            vertex.detail,
            uri,
            range,
            resolveVSCodeLocation(this.vscode, session.document, vertex.selectionLocation).range
        );

        this.#origins.set(item, { session, vertex });

        return item;
    }
}
