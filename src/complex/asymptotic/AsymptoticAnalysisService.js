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
    definitionMeasure,
    distinctMeasureName
} from "./FunctionCostDefinitions.js";
import { createFunctionCostResolution } from "./FunctionCostCallResolution.js";
import { prepareFunctionRecurrences } from "./FunctionRecurrenceResolution.js";
import { classifyCostTree } from "./CostTreeClassification.js";
import { attachLineOrders } from "./LineOrders.js";
import {
    attachAnalysisModel,
    attachScenarioAnalysisModel,
    attachRecurrenceModel,
    attachFunctionSummaryModel,
    attachFunctionCallGraphModel,
    attachInterproceduralProvenanceModel
} from "./CostAnalysisMetadata.js";
import { MEASURE_NAME } from "../algebra/MeasureName.js";
import { orderKey } from "./AsymptoticOrder.js";
import { untransferredCallees } from "../scenario/WitnessTransfer.js";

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
            const contextFor = (scenario, measureName, create = resolution.createContext) =>
                create({
                    bounds,
                    functionName: create === resolution.createProbeContext ? functionName : null,
                    functionLocation:
                        definition?.node.location ??
                        null,
                    measure:
                        definitionMeasure(
                            definition
                        ),
                    measureName,
                    sizeNormalizer:
                        definition
                            ?.sizeNormalizer ??
                        globalSizeNormalizer,
                    allowedSymbols:
                        definition == null
                            ? null
                            : allowedFunctionSymbols(
                                definition,
                                measureName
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
                    worstCallees: root.untransferredCallees?.best,
                    scenario
                });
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
            // Con sus argumentos, una llamada cuesta lo mismo para cualquier
            // entrada si el piso de toda ejecución alcanza su peor caso.
            const dependsOnData = call => {
                const [low, high] = [FunctionCostScenario.LOWER, FunctionCostScenario.WORST].map(scenario =>
                    this.classifier.classify(call, contextFor(scenario, MEASURE_NAME, resolution.createProbeContext))
                );

                return !low.known || !high.known ||
                    low.boundKind !== "tight" || high.boundKind !== "tight" ||
                    orderKey(low) !== orderKey(high);
            };

            // Las de su propia recursión las resuelve la recurrencia.
            const helperNode = name =>
                functionName != null && callees.component(name) === callees.component(functionName)
                    ? null
                    : callees.node(name);

            Object.defineProperty(root, "untransferredCallees", {
                value: Object.freeze({
                    best: untransferredCallees(root, FunctionCostScenario.BEST, helperNode, dependsOnData, root.levels),
                    worst: untransferredCallees(root, FunctionCostScenario.WORST, helperNode, dependsOnData, root.levels)
                })
            });

            // El orden de la función y el contexto con el que se clasifican sus
            // instrucciones, según el nombre que lleve la medida recursiva.
            const evaluate = measureName => {
                const contexts = {
                    worst: contextFor(FunctionCostScenario.WORST, measureName),
                    best: contextFor(FunctionCostScenario.BEST, measureName),
                    lower: contextFor(FunctionCostScenario.LOWER, measureName),
                    callees
                };
                const orderOf = scenario =>
                    definition == null
                        ? null
                        : resolveFunction(
                            functionName,
                            formalArguments,
                            contexts[scenario],
                            scenario,
                            null,
                            { root: true }
                        );

                return {
                    measureName,
                    contexts,
                    worst: orderOf(FunctionCostScenario.WORST),
                    best: orderOf(FunctionCostScenario.BEST)
                };
            };
            let evaluation = evaluate(MEASURE_NAME);
            const measureName = distinctMeasureName(definition, [evaluation.worst, evaluation.best]);

            if (measureName !== MEASURE_NAME) {
                evaluation = evaluate(measureName);
            }

            const { contexts } = evaluation;

            Object.defineProperty(root, "measureName", { value: measureName });

            classifyCostTree(
                this.classifier,
                root,
                contexts,
                recordsByRoot.get(root).records,
                evaluation.worst,
                recordsByRoot.get(root).scenarioRecords,
                evaluation.best
            );
            attachLineOrders(this.classifier, root, contexts);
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
