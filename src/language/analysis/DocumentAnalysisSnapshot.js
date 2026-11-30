const COST_STATE = new WeakMap();

/**
 * Resultado estable del análisis de una versión concreta de un documento.
 * El análisis de costo se conserva de forma perezosa en un WeakMap para
 * mantener inmutable la superficie pública del snapshot.
 */
export class DocumentAnalysisSnapshot {

    constructor(options = {}) {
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
            null;
        this.semanticModel =
            options.analysis.semanticModel;

        COST_STATE.set(this, {
            resolved: false,
            result: null,
            analyzeCost:
                options.analyzeCost,
            performanceMonitor:
                options.performanceMonitor ??
                null
        });

        Object.freeze(this);
    }

    get hasCostAnalysis() {
        return COST_STATE.get(this)
            ?.resolved ?? false;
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
            const analyze = () =>
                state.analyzeCost(
                    this.ast,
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
