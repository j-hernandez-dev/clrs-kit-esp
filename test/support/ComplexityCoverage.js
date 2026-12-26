import {
    TerminationAnalysisStatus
} from "../../src/complex/iteration/TerminationAnalysis.js";
import { ENTRY_FUNCTION_NAME } from "../../src/standard-library/LibraryNames.js";
import { withoutInternalMark } from "../../src/complex/algebra/InternalNameMark.js";

/**
 * Resultado de una función en una palabra, para las pruebas: separa un orden
 * demostrado, una cota y los motivos por los que no hay conclusión. El detalle
 * está en el informe.
 */
export const ComplexityCoverageOutcome =
    Object.freeze({
        EXACT: "exact",
        UPPER_BOUND: "upper-bound",
        LOWER_BOUND: "lower-bound",
        CONDITIONAL: "conditional",
        NON_TERMINATING: "non-terminating",
        SEMANTIC_ERROR: "semantic-error",
        UNKNOWN: "unknown"
    });

/**
 * Reduce un informe ya calculado a esas clasificaciones. El detalle de cada causa
 * sigue en `unknownComplexityAnalysis`.
 */
export function summarizeComplexityCoverage({
    report = null,
    semanticError = null,
    functionName = null,
    scenario = "worst"
} = {}) {
    if (semanticError != null) {
        return freezeResult({
            outcome:
                ComplexityCoverageOutcome
                    .SEMANTIC_ERROR,
            notation: [],
            unknownCodes: [],
            termination: [],
            scenario,
            functionName: null,
            functions: []
        });
    }

    if (
        !Array.isArray(
            report?.statementsCost
        )
    ) {
        throw new TypeError(
            "Complexity coverage requires a cost report or a semantic error."
        );
    }

    requireScenario(scenario);

    const functions = report.statementsCost
        .filter(node =>
            node.type ===
            "FunctionDeclaration"
        )
        .map(node =>
            summarizeFunctionCoverage(
                node,
                report
            )
        );
    const selected = selectFunctions(
        functions,
        functionName
    );
    const scenarios = scenario === "both"
        ? ["best", "worst"]
        : [scenario];
    const selectedResults = selected.flatMap(
        item => scenarios.map(name =>
            item.scenarios[name]
        )
    );
    const aggregate = aggregateResults(
        selectedResults
    );

    return freezeResult({
        ...aggregate,
        scenario,
        functionName:
            functionName == null
                ? inferredFunctionName(
                    selected,
                    functions
                )
                : selected[0]?.name ?? null,
        functions
    });
}

function classifyOutcome({
    termination,
    hasUpperBound,
    hasLowerBound,
    hasUnknown,
    hasConditional,
    hasExact
}) {
    if (
        termination.includes(
            TerminationAnalysisStatus
                .NON_TERMINATING
        )
    ) {
        return ComplexityCoverageOutcome
            .NON_TERMINATING;
    }

    if (
        termination.includes(
            TerminationAnalysisStatus
                .MAY_TERMINATE
        )
    ) {
        return ComplexityCoverageOutcome
            .CONDITIONAL;
    }

    if (
        hasUnknown
    ) {
        return ComplexityCoverageOutcome
            .UNKNOWN;
    }

    if (hasConditional) {
        return ComplexityCoverageOutcome
            .CONDITIONAL;
    }

    if (hasUpperBound) {
        return ComplexityCoverageOutcome
            .UPPER_BOUND;
    }

    if (hasLowerBound) {
        return ComplexityCoverageOutcome
            .LOWER_BOUND;
    }

    if (!hasExact) {
        return ComplexityCoverageOutcome
            .UPPER_BOUND;
    }

    return ComplexityCoverageOutcome.EXACT;
}

function summarizeFunctionCoverage(
    node,
    report
) {
    // Se informa con el nombre escrito por el usuario, sin la marca interna.
    const costName = withoutInternalMark(
        node.functionCostSummary?.name ??
        `T${node.id?.value ?? "FUNCION"}`
    );
    const name = sourceFunctionName(costName);

    return Object.freeze({
        name,
        costName,
        location:
            freezeLocation(node.location),
        scenarios: Object.freeze({
            best:
                summarizeFunctionScenario(
                    node,
                    report,
                    "best"
                ),
            worst:
                summarizeFunctionScenario(
                    node,
                    report,
                    "worst"
                )
        })
    });
}

function summarizeFunctionScenario(
    node,
    report,
    scenario
) {
    const nodes = collectNodes([node]);
    const scenarioAnalysis =
        node.scenarioAsymptoticAnalysis;
    const analysis =
        scenarioAnalysis?.[scenario] ??
        node.asymptoticAnalysis ??
        null;
    const recurrence = scenario === "best"
        ? node.bestRecurrenceAnalysis ?? null
        : node.recurrenceAnalysis ?? null;
    const confidence =
        scenarioAnalysis?.confidence?.[scenario] ??
        node.scenarioCost
            ?.confidence?.[scenario] ??
        "unknown";
    const boundKind =
        recurrence?.boundKind ??
        analysis?.boundKind ??
        "tight";
    const termination = unique(
        nodes
            .map(item =>
                item.iterationAnalysis
                    ?.termination?.status ??
                null
            )
            .filter(Boolean)
    );
    const reasons = nodes.flatMap(item =>
        report.unknownComplexityAnalysis
            ?.get(item) ?? []
    ).filter(reason =>
        reason.scenario === scenario ||
        reason.scenario === "both"
    );
    const unknownCodes = unique(
        reasons.map(reason => reason.code)
    );
    const status =
        analysis?.status ?? "unknown";
    const hasUpperBound =
        boundKind === "upper" ||
        [
            "upper-bound",
            "syntactic-bound"
        ].includes(confidence);
    const hasLowerBound =
        boundKind === "lower" ||
        confidence === "lower-bound";
    const hasExact =
        confidence === "exact" &&
        boundKind === "tight" &&
        recurrence?.tight !== false;
    const outcome = classifyOutcome({
        termination,
        hasUpperBound,
        hasLowerBound,
        hasUnknown:
            status === "unknown",
        hasConditional:
            status === "conditional",
        hasExact
    });

    return Object.freeze({
        scenario,
        outcome,
        status,
        confidence,
        boundKind,
        notation:
            analysis?.notation ?? "O(?)",
        unknownCodes:
            Object.freeze(unknownCodes),
        termination:
            Object.freeze(termination),
        conditions:
            Object.freeze([
                ...(analysis?.assumptions ?? [])
            ]),
        verified:
            outcome !==
                ComplexityCoverageOutcome.UNKNOWN &&
            outcome !==
                ComplexityCoverageOutcome.SEMANTIC_ERROR
    });
}

function selectFunctions(functions, functionName) {
    if (functionName != null) {
        const expected = String(functionName);
        const selected = functions.filter(item =>
            item.name === expected ||
            item.costName === expected
        );

        if (selected.length === 0) {
            throw new RangeError(
                `No existe una funcion de cobertura llamada ${functionName}.`
            );
        }

        return selected;
    }

    const principal = functions.find(item =>
        item.name === ENTRY_FUNCTION_NAME
    );

    return principal == null
        ? functions
        : [principal];
}

function aggregateResults(results) {
    if (results.length === 0) {
        return {
            outcome:
                ComplexityCoverageOutcome.UNKNOWN,
            notation: [],
            unknownCodes: [],
            termination: []
        };
    }

    return {
        outcome:
            aggregateOutcome(
                results.map(item =>
                    item.outcome
                )
            ),
        notation: unique(
            results.map(item =>
                item.notation
            )
        ),
        unknownCodes: unique(
            results.flatMap(item =>
                item.unknownCodes
            )
        ),
        termination: unique(
            results.flatMap(item =>
                item.termination
            )
        )
    };
}

function aggregateOutcome(outcomes) {
    const priority = [
        ComplexityCoverageOutcome
            .SEMANTIC_ERROR,
        ComplexityCoverageOutcome
            .NON_TERMINATING,
        ComplexityCoverageOutcome.UNKNOWN,
        ComplexityCoverageOutcome.CONDITIONAL,
        ComplexityCoverageOutcome.UPPER_BOUND,
        ComplexityCoverageOutcome.LOWER_BOUND,
        ComplexityCoverageOutcome.EXACT
    ];

    return priority.find(outcome =>
        outcomes.includes(outcome)
    ) ?? ComplexityCoverageOutcome.UNKNOWN;
}

function collectNodes(roots) {
    const nodes = [];
    const visited = new Set();

    const visit = node => {
        if (
            node == null ||
            typeof node !== "object" ||
            visited.has(node)
        ) {
            return;
        }

        visited.add(node);
        nodes.push(node);

        for (const instruction of node.instructions ?? []) {
            visit(instruction);
        }
    };

    for (const root of roots) {
        visit(root);
    }

    return nodes;
}

function freezeResult({
    outcome,
    notation,
    unknownCodes,
    termination,
    scenario = "worst",
    functionName = null,
    functions = []
}) {
    return Object.freeze({
        outcome,
        scenario,
        functionName,
        notation: Object.freeze([...notation]),
        unknownCodes: Object.freeze([...unknownCodes]),
        termination: Object.freeze([...termination]),
        functions: Object.freeze([...functions])
    });
}

function requireScenario(scenario) {
    if (
        !["best", "worst", "both"]
            .includes(scenario)
    ) {
        throw new TypeError(
            `Unknown complexity coverage scenario: ${scenario}.`
        );
    }
}

function inferredFunctionName(
    selected,
    functions
) {
    return selected.length === 1
        ? selected[0].name
        : selected.length ===
            functions.length
            ? null
            : selected[0]?.name ?? null;
}

function sourceFunctionName(name) {
    const value = String(name);

    return value.startsWith("T")
        ? value.slice(1)
        : value;
}

function freezeLocation(location) {
    return location == null
        ? null
        : Object.freeze({
            ...location
        });
}

function unique(values) {
    return [...new Set(values)].sort();
}
