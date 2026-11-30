import {
    NodeTypes
} from "../../ast/core/NodeTypes.js";
import {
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
            markReachable(statement);

            if (
                statement.type !==
                NodeTypes.FUNCTION_DECLARATION
            ) {
                continue;
            }

            const paths = collectFunctionControlFlowPaths(
                statement,
                markReachable
            );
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
            const sitesByNode = new WeakMap(
                dataFlow.callSites.map(site => [
                    site.node,
                    site
                ])
            );

            analyses.push(dataFlow);
            for (const node of dataFlow.reachable) {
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
