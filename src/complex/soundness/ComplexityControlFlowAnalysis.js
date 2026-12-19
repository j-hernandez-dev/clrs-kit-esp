import { createFunctionIR } from "../ir/FunctionIR.js";

/**
 * Modelo de flujo deliberadamente pequeño para el cortafuegos de solidez.
 *
 * No intenta sustituir un CFG/SSA completo. Su contrato es más acotado:
 * conserva qué instrucciones son alcanzables, corta el flujo después de
 * `retornar` y registra los caminos de salida y las guardas que protegen las
 * llamadas. Los analizadores posteriores pueden rechazar una demostración
 * cuando esta evidencia no basta, en vez de publicar un resultado exacto.
 */
export class ComplexityControlFlowAnalysis {

    constructor({
        reachable = [],
        functions = [],
        analyses = []
    } = {}) {
        this.reachable = new WeakSet(
            reachable
        );
        this.functions = Object.freeze(
            functions.map(record =>
                freezeFunctionRecord(record)
            )
        );
        this.functionByName = new Map(
            this.functions.map(record => [
                record.name,
                record
            ])
        );
        this.functionByNode = new WeakMap(
            this.functions.map(record => [
                record.node,
                record
            ])
        );
        this.analysisByName = new Map(
            analyses.map(analysis => [
                analysis.graph.name,
                analysis
            ])
        );
        this.analysisByNode = new WeakMap(
            analyses.map(analysis => [
                analysis.graph.node,
                analysis
            ])
        );
        this.blockByNode = new WeakMap();
        this.stateBeforeByNode = new WeakMap();
        this.stateAfterByNode = new WeakMap();
        this.contextBeforeByNode = new WeakMap();
        this.contextAfterByNode = new WeakMap();
        this.loopEntryStateByNode = new WeakMap();
        this.callSiteByNode = new WeakMap();

        for (const analysis of analyses) {
            for (const site of analysis.callSites) {
                this.callSiteByNode.set(
                    site.node,
                    site
                );
            }

            for (const block of analysis.graph.blocks) {
                for (const node of block.astNodes) {
                    this.blockByNode.set(node, block);
                    const before = analysis
                        .stateBeforeByNode.get(node);
                    const after = analysis
                        .stateAfterByNode.get(node);
                    const beforeContext = analysis
                        .contextBeforeByNode.get(node);
                    const afterContext = analysis
                        .contextAfterByNode.get(node);

                    if (before != null) {
                        this.stateBeforeByNode.set(
                            node,
                            before
                        );
                    }
                    if (after != null) {
                        this.stateAfterByNode.set(
                            node,
                            after
                        );
                    }
                    if (beforeContext != null) {
                        this.contextBeforeByNode.set(
                            node,
                            beforeContext
                        );
                    }
                    if (afterContext != null) {
                        this.contextAfterByNode.set(
                            node,
                            afterContext
                        );
                    }
                }

                const loopEntry = analysis
                    .loopEntryStateByNode
                    .get(block.node);

                if (loopEntry != null) {
                    this.loopEntryStateByNode.set(
                        block.node,
                        loopEntry
                    );
                }
            }
        }
    }

    isReachable(node) {
        return this.reachable.has(node);
    }

    getFunction(value) {
        if (typeof value === "string") {
            return this.functionByName.get(
                value
            ) ?? null;
        }

        return this.functionByNode.get(
            value
        ) ?? null;
    }

    getGraph(value) {
        return this.getAnalysis(value)
            ?.graph ?? null;
    }

    getBlock(node) {
        return this.blockByNode.get(node) ??
            null;
    }

    getStateBefore(node) {
        return this.stateBeforeByNode
            .get(node) ?? null;
    }

    getStateAfter(node) {
        return this.stateAfterByNode
            .get(node) ?? null;
    }

    getContextBefore(node) {
        return this.contextBeforeByNode
            .get(node) ?? null;
    }

    getContextAfter(node) {
        return this.contextAfterByNode
            .get(node) ?? null;
    }

    createResolverBefore(node, options = {}) {
        return this.getStateBefore(node)
            ?.createResolver(options) ??
            null;
    }

    getLoopEntryState(node) {
        return this.loopEntryStateByNode
            .get(node) ?? null;
    }

    createResolverAtLoopEntry(
        node,
        options = {}
    ) {
        return this.getLoopEntryState(node)
            ?.createResolver(options) ??
            null;
    }

    getCallSite(node) {
        return this.callSiteByNode.get(node) ??
            null;
    }

    getAnalysis(value) {
        if (typeof value === "string") {
            return this.analysisByName.get(value) ??
                null;
        }

        return this.analysisByNode.get(value) ??
            null;
    }
}

function freezeFunctionRecord(record) {
    const ir = createFunctionIR(record.node);
    // Las decisiones y el CFG siguen identificándose por la condición fuente.
    // La vista semántica se comparte entre salidas y sitios de llamada.
    const project = constraint => {
        const guard = ir.guard(constraint.condition);
        return guard === constraint.condition ? constraint : Object.freeze({ ...constraint, guard });
    };
    return Object.freeze({
        name: record.name,
        node: record.node,
        ir,
        graph: record.graph ?? null,
        exits: Object.freeze(
            record.exits.map(exit =>
                freezePath(exit, project)
            )
        ),
        callSites: Object.freeze(
            record.callSites.map(site =>
                Object.freeze({
                    node: site.node,
                    name: site.name,
                    constraints: Object.freeze(site.constraints.map(project)),
                    symbolic:
                        site.symbolic ?? null
                })
            )
        )
    });
}

function freezePath(path, project) {
    return Object.freeze({
        kind: path.kind,
        calls: Object.freeze([
            ...path.calls
        ].sort()),
        constraints: Object.freeze(path.constraints.map(project)),
        location:
            path.location == null
                ? null
                : Object.freeze({
                    ...path.location
                })
    });
}
