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
        // Las funciones llamadas se clasifican antes que quien las llama:
        // quien llama hereda si el mejor o el peor caso del llamado sólo es
        // una cota (ver boundByCallees). Los registros conservan el orden
        // del programa.
        const evaluationIndex = new Map(
            callGraph.evaluationOrder.flatMap((component, index) =>
                component.names.map(name => [name, index])
            )
        );
        const classificationOrder = roots
            .map((root, position) => ({
                root,
                position,
                index:
                    evaluationIndex.get(functionNameFromNode(root)) ??
                    Number.POSITIVE_INFINITY
            }))
            .sort((left, right) =>
                left.index - right.index ||
                left.position - right.position
            )
            .map(item => item.root);
        const recordsByRoot = new Map(
            roots.map(root => [root, { records: [], scenarioRecords: [] }])
        );
        const callees = Object.freeze({
            node: name => functions.get(name)?.node ?? null,
            component: name => callGraph.getComponent(name)?.id ?? null
        });

        for (const root of classificationOrder) {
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
                    }),
                callees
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
                recordsByRoot.get(root).records,
                rootOrder,
                recordsByRoot.get(root).scenarioRecords,
                bestRootOrder
            );
            const sizes = definition?.sizeNormalizer?.entries();
            if (sizes?.length) {
                Object.defineProperty(root, "structuralSizes", { value: Object.freeze(sizes) });
            }
        }

        for (const root of roots) {
            records.push(...recordsByRoot.get(root).records);
            scenarioRecords.push(...recordsByRoot.get(root).scenarioRecords);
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
