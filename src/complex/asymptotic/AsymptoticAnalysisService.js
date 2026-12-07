import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { AsymptoticAnalysisModel } from "./AsymptoticAnalysisModel.js";
import { AsymptoticClassifier } from "./AsymptoticClassifier.js";
import { RecurrenceAnalysisModel } from "../recurrence/RecurrenceAnalysisModel.js";
import { RecurrenceSolver } from "../recurrence/RecurrenceSolver.js";
import { MutualRecurrenceSolver } from "../recurrence/MutualRecurrenceSolver.js";
import { ScenarioAsymptoticAnalysisModel } from "../scenario/index.js";
import { FunctionCostScenario, FunctionCostSummaryModel } from "../function-summary/index.js";
import { FunctionCallGraph, FunctionCallGraphModel } from "../call-graph/index.js";
import {
    collectFunctions,
    collectSymbolBounds,
    createSizeNormalizer,
    functionNameFromNode,
    allowedFunctionSymbols,
    scaleFunctionSymbols,
    localFunctionSymbols,
    definitionMeasure
} from "./FunctionCostDefinitions.js";
import { createFunctionCostResolution } from "./FunctionCostCallResolution.js";
import { prepareFunctionRecurrences } from "./FunctionRecurrenceResolution.js";
import { classifyCostTree } from "./CostTreeClassification.js";
import {
    attachAnalysisModel,
    attachScenarioAnalysisModel,
    attachRecurrenceModel,
    attachFunctionSummaryModel,
    attachFunctionCallGraphModel,
    attachInterproceduralProvenanceModel
} from "./CostAnalysisMetadata.js";

// Orquesta el análisis y publica sus resultados; la presentación sólo consume esos modelos.
export class AsymptoticAnalysisService {

    constructor(options = {}) {
        this.classifier =
            options.classifier ??
            new AsymptoticClassifier();
        this.recurrenceSolver =
            options.recurrenceSolver ??
            new RecurrenceSolver();
        this.mutualRecurrenceSolver =
            options.mutualRecurrenceSolver ??
            new MutualRecurrenceSolver({
                recurrenceSolver:
                    this.recurrenceSolver
            });
    }

    analyze(report) {
        const roots =
            report?.statementsCost;

        if (!Array.isArray(roots)) {
            throw new TypeError(
                "Asymptotic analysis requires a cost report."
            );
        }

        const recurrenceInput =
            report.recurrenceInputAnalysis ??
            null;
        const functions =
            collectFunctions(
                roots,
                recurrenceInput,
                report.controlFlowAnalysis ??
                    null
            );
        const callGraph =
            new FunctionCallGraph(
                functions,
                recurrenceInput
            );
        const componentSystems =
            prepareFunctionRecurrences(
                this.mutualRecurrenceSolver,
                callGraph,
                functions
            );
        const globalBounds =
            collectSymbolBounds(
                roots.filter(root =>
                    root.type !==
                    "FunctionDeclaration"
                )
            );
        const globalSizeNormalizer =
            createSizeNormalizer(
                roots.filter(root =>
                    root.type !==
                    "FunctionDeclaration"
                )
            );
        const resolution = createFunctionCostResolution({
            classifier: this.classifier,
            recurrenceSolver: this.recurrenceSolver,
            mutualRecurrenceSolver: this.mutualRecurrenceSolver,
            functions,
            componentSystems
        });
        const resolveFunction = resolution.resolveFunction;
        const scenarioRecords = [];
        const records = [];

        for (const root of roots) {
            const functionName =
                functionNameFromNode(root);
            const bounds =
                functionName == null
                    ? globalBounds
                    : functions.get(
                        functionName
                    )?.bounds ??
                    new Map();
            const definition =
                functionName == null
                    ? null
                    : functions.get(
                        functionName
                    ) ?? null;
            const contexts = {
                worst:
                    resolution.createContext({
                        bounds,
                        functionName: null,
                        functionLocation:
                            definition?.node.location ??
                            null,
                        measure:
                            definitionMeasure(
                                definition
                            ),
                        sizeNormalizer:
                            definition
                                ?.sizeNormalizer ??
                            globalSizeNormalizer,
                        allowedSymbols:
                            definition == null
                                ? null
                                : allowedFunctionSymbols(
                                    definition
                                ),
                        scaleSymbols:
                            definition == null
                                ? null
                                : scaleFunctionSymbols(
                                    definition
                                ),
                        localSymbols:
                            definition == null
                                ? null
                                : localFunctionSymbols(
                                    definition
                                ),
                        relationalContext:
                            definition
                                ?.relationalContext ??
                            null,
                        scenario:
                            FunctionCostScenario
                                .WORST
                    }),
                best:
                    resolution.createContext({
                        bounds,
                        functionName: null,
                        functionLocation:
                            definition?.node.location ??
                            null,
                        measure:
                            definitionMeasure(
                                definition
                            ),
                        sizeNormalizer:
                            definition
                                ?.sizeNormalizer ??
                            globalSizeNormalizer,
                        allowedSymbols:
                            definition == null
                                ? null
                                : allowedFunctionSymbols(
                                    definition
                                ),
                        scaleSymbols:
                            definition == null
                                ? null
                                : scaleFunctionSymbols(
                                    definition
                                ),
                        localSymbols:
                            definition == null
                                ? null
                                : localFunctionSymbols(
                                    definition
                                ),
                        relationalContext:
                            definition
                                ?.relationalContext ??
                            null,
                        scenario:
                            FunctionCostScenario
                                .BEST
                    }),
                lower:
                    resolution.createContext({
                        bounds,
                        functionName: null,
                        functionLocation:
                            definition?.node.location ??
                            null,
                        measure:
                            definitionMeasure(
                                definition
                            ),
                        sizeNormalizer:
                            definition
                                ?.sizeNormalizer ??
                            globalSizeNormalizer,
                        allowedSymbols:
                            definition == null
                                ? null
                                : allowedFunctionSymbols(
                                    definition
                                ),
                        scaleSymbols:
                            definition == null
                                ? null
                                : scaleFunctionSymbols(
                                    definition
                                ),
                        localSymbols:
                            definition == null
                                ? null
                                : localFunctionSymbols(
                                    definition
                                ),
                        relationalContext:
                            definition
                                ?.relationalContext ??
                            null,
                        scenario:
                            FunctionCostScenario
                                .LOWER
                    })
            };
            const formalArguments =
                definition == null
                    ? []
                    : definition.summary
                        .parameters
                        .map(parameter =>
                            Cost.symbol(
                                parameter
                            )
                        );
            const rootOrder =
                definition == null
                    ? null
                    : resolveFunction(
                        functionName,
                        formalArguments,
                        contexts.worst,
                        FunctionCostScenario
                            .WORST,
                        null,
                        { root: true }
                    );

            const bestRootOrder =
                definition == null
                    ? null
                    : resolveFunction(
                    functionName,
                    formalArguments,
                    contexts.best,
                    FunctionCostScenario
                        .BEST,
                    null,
                    { root: true }
                    );

            classifyCostTree(
                this.classifier,
                root,
                contexts,
                records,
                rootOrder,
                scenarioRecords,
                bestRootOrder
            );
        }

        const model =
            new AsymptoticAnalysisModel(
                records
            );

        attachAnalysisModel(
            report,
            model
        );
        attachScenarioAnalysisModel(
            report,
            new ScenarioAsymptoticAnalysisModel(
                scenarioRecords
            )
        );
        attachRecurrenceModel(
            report,
            new RecurrenceAnalysisModel(
                resolution.recurrenceRecords
            )
        );
        attachFunctionSummaryModel(
            report,
            new FunctionCostSummaryModel(
                [...functions.values()]
                    .map(definition => ({
                        node:
                            definition.node,
                        summary:
                            definition.summary
                    }))
            )
        );
        attachFunctionCallGraphModel(
            report,
            new FunctionCallGraphModel(
                callGraph,
                resolution.componentRecords
            )
        );
        attachInterproceduralProvenanceModel(
            report,
            resolution.buildProvenance()
        );

        return model;
    }
}
