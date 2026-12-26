import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { walkAST } from "../../ast/visitors/walkAST.js";
import {
    ControlFlowBlockKind,
    ControlFlowDataFlowAnalysis
} from "../control-flow/index.js";
import {
    SymbolicValueResolver
} from "../iteration/SymbolicValueResolver.js";
import { ComplexityControlFlowAnalysis } from "./ComplexityControlFlowAnalysis.js";
import { collectFunctionControlFlowPaths } from "./FunctionControlFlowPaths.js";

export class ComplexityControlFlowAnalysisService {

    constructor(options = {}) {
        this.dataFlowAnalyzer =
            options.dataFlowAnalyzer ??
            new ControlFlowDataFlowAnalysis();
    }

    analyze(ast, options = {}) {
        if (ast?.type !== NodeTypes.PROGRAM) {
            throw new TypeError(
                "Complexity control-flow analysis requires a Program AST."
            );
        }

        const reachable = [];
        const reachableSet = new WeakSet();
        const functions = [];
        const analyses = [];
        const markReachable = node => {
            if (
                node != null &&
                typeof node === "object" &&
                !reachableSet.has(node)
            ) {
                reachableSet.add(node);
                reachable.push(node);
            }
        };

        for (const statement of ast.statements ?? []) {
            if (
                statement.type !==
                NodeTypes.FUNCTION_DECLARATION
            ) {
                // El código global no tiene grafo de flujo: cuenta entero, también lo
                // que está dentro de un `si` o de un ciclo.
                walkAST(statement, markReachable);
                continue;
            }

            markReachable(statement);

            const dataFlow =
                this.dataFlowAnalyzer
                    .analyzeFunction(
                        statement,
                        {
                            createResolver: () =>
                                new SymbolicValueResolver(
                                    undefined,
                                    {
                                        functionSummaryResolver:
                                            options
                                                .functionSummaryResolver ??
                                            null
                                    }
                                ),
                            functionSummaryResolver:
                                options
                                    .functionSummaryResolver ??
                                null
                        }
                    );
            const paths = collectFunctionControlFlowPaths(statement, markReachable, node =>
                dataFlow.stateBeforeByNode.get(node)?.createResolver().flowTruth(node) ?? null);
            const sitesByNode = new WeakMap(
                dataFlow.callSites.map(site => [
                    site.node,
                    site
                ])
            );

            const possible = new WeakSet(paths.callSites.map(site => site.node));
            analyses.push({ ...dataFlow, callSites: dataFlow.callSites.filter(site => possible.has(site.node)) });
            // El CFG estructural conserva las dos aristas. No reintroducir
            // instrucciones descartadas por una guarda o un retorno seguro.
            for (const node of dataFlow.reachable) {
                const block = dataFlow.graph.getBlock(node);
                if (block?.kind === ControlFlowBlockKind.STATEMENT && !reachableSet.has(block.node)) continue;
                if (node.type === NodeTypes.FUNCTION_CALL && !possible.has(node)) continue;
                markReachable(node);
            }
            functions.push({
                ...paths,
                graph: dataFlow.graph,
                callSites: paths.callSites.map(site => ({
                    ...site,
                    symbolic:
                        sitesByNode.get(site.node) ??
                        null
                }))
            });
        }

        return new ComplexityControlFlowAnalysis({
            reachable,
            functions,
            analyses
        });
    }
}
