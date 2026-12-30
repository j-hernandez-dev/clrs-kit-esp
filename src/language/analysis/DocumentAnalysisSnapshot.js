const COST_STATE = new WeakMap();

/**
 * Resultado estable del análisis de una versión concreta de un documento.
 * El análisis de costo se conserva de forma perezosa en un WeakMap para
 * mantener inmutable la superficie pública del snapshot.
 */
export class DocumentAnalysisSnapshot {
    #analysis;

    constructor(options = {}) {
        this.#analysis = options.analysis;
        this.key = options.key;
        this.version = options.version;
        this.sourceCode = options.sourceCode;
        this.ok = options.analysis.ok;
        this.diagnostics =
            options.analysis.diagnostics;
        this.frontend =
            options.analysis.frontend;
        this.ast =
            options.analysis.frontend?.ast ??
            options.analysis.ast ??
            null;
        // Ruta del documento y, si incluye otros archivos, el programa
        // enlazado y los archivos de los que depende este resultado.
        this.sourcePath = options.sourcePath ?? null;
        this.linked = options.analysis.linked ?? null;
        this.dependencies = Object.freeze([
            ...(options.analysis.dependencies ?? [])
        ]);

        COST_STATE.set(this, {
            resolved: false,
            result: null,
            documentResult: null,
            analyzeCost:
                options.analyzeCost,
            performanceMonitor:
                options.performanceMonitor ??
                null
        });

        Object.freeze(this);
    }

    /** Puede calcularse la primera vez que se pide. */
    get semanticModel() {
        return this.#analysis.semanticModel;
    }

    get hasCostAnalysis() {
        return COST_STATE.get(this)
            ?.resolved ?? false;
    }

    /**
     * El costo limitado a este documento, para lo que se dibuja sobre su
     * texto (el visualizador de costos): las instrucciones de los archivos
     * incluidos quedan fuera. Sin cabecera es el mismo resultado.
     */
    getDocumentCostAnalysisResult() {
        const state = COST_STATE.get(this);
        const result = this.getCostAnalysisResult();

        if (!result.ok || this.linked == null) {
            return result;
        }

        state.documentResult ??= analysisSuccess(
            localizeCostTree(result.value, this.linked.rootId)
        );

        return state.documentResult;
    }

    getCostAnalysisResult() {
        const state = COST_STATE.get(this);

        if (state.resolved) {
            return state.result;
        }

        state.resolved = true;

        if (!this.ok || this.ast == null) {
            state.result = analysisFailure(
                this.diagnostics
            );

            return state.result;
        }

        try {
            // Con cabecera, el costo es el del programa enlazado: las funciones
            // incluidas se analizan con su cuerpo.
            const analyze = () =>
                state.analyzeCost(
                    this.linked?.ast ?? this.ast,
                    this
                );
            const value =
                state.performanceMonitor == null
                    ? analyze()
                    : state.performanceMonitor
                        .measure(
                            "analysis.cost",
                            analyze
                        );

            state.result =
                analysisSuccess(value);
        } catch (error) {
            state.result = analysisFailure([
                error
            ]);
        }

        return state.result;
    }
}

/** También lo que no es enumerable, como los motivos de lo que no se pudo determinar. */
function localizeCostTree(tree, rootSourceId) {
    const local = Object.create(Object.getPrototypeOf(tree), Object.getOwnPropertyDescriptors(tree));

    local.statementsCost = (tree.statementsCost ?? []).filter(node =>
        node?.location?.sourceId == null ||
        node.location.sourceId === rootSourceId
    );

    return local;
}

function analysisSuccess(value) {
    return Object.freeze({
        ok: true,
        value,
        errors: Object.freeze([])
    });
}

function analysisFailure(errors) {
    return Object.freeze({
        ok: false,
        value: null,
        errors: Object.freeze([
            ...(errors ?? [])
        ])
    });
}
