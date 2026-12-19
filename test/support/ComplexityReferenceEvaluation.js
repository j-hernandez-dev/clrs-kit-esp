/**
 * Evaluación del catálogo de referencia del analizador de complejidad.
 *
 * Para cada entrada y escenario (mejor y peor caso):
 * 1. obtiene la conclusión del analizador real (`CostAnalysisVisitor`);
 * 2. mide los pasos ejecutados con el oráculo empírico;
 * 3. valida el propio catálogo: el orden esperado debe explicar la medición;
 * 4. contrasta la conclusión del analizador con el orden esperado
 *    (comparación simbólica) y con la medición (comparación empírica);
 * 5. la clasifica para el tablero.
 *
 * Lo usan `test/complexity.reference.test.js` y
 * `scripts/complexity/report-reference-catalog.mjs`.
 */
import { analyzeCoverageCase } from "./ComplexityAnalysis.js";
import {
    compareAsymptoticGrowth,
    parseAsymptoticNotation,
    tryParseAsymptoticNotation
} from "./AsymptoticNotation.js";
import {
    checkGrowth,
    compileMeasuredFunction,
    measureSteps
} from "./EmpiricalComplexityOracle.js";

export const REFERENCE_SCENARIOS = Object.freeze(["best", "worst"]);

/**
 * Clasificación de una conclusión del analizador frente al orden esperado.
 * El orden de la lista es el del tablero.
 */
export const ReferenceClassification = Object.freeze({
    THETA: "theta",
    UPPER_TIGHT: "upper-tight",
    UPPER_LOOSE: "upper-loose",
    LOWER: "lower",
    CONDITIONAL: "conditional",
    UNKNOWN: "unknown",
    UNVERIFIABLE: "unverifiable",
    UNSOUND: "unsound"
});

const CLASSIFICATION_LABELS = Object.freeze({
    [ReferenceClassification.THETA]: "Θ correcto",
    [ReferenceClassification.UPPER_TIGHT]: "O del orden exacto (falta Ω)",
    [ReferenceClassification.UPPER_LOOSE]: "O holgada",
    [ReferenceClassification.LOWER]: "Ω correcta",
    [ReferenceClassification.CONDITIONAL]: "condicionado",
    [ReferenceClassification.UNKNOWN]: "no determinado",
    [ReferenceClassification.UNVERIFIABLE]: "no verificable",
    [ReferenceClassification.UNSOUND]: "AFIRMACIÓN FALSA"
});

/**
 * @param {ReturnType<typeof import("../fixtures/complexity-reference-catalog.js")["complexityReferenceCatalog"][number]>} entry
 */
export async function evaluateReferenceEntry(entry, options) {
    const { summary, termination } = analyzeCoverageCase({ ...entry, scenario: "both" }, options);
    const compiled = await compileMeasuredFunction(
        entry.source,
        entry.functionName
    );
    const scenarios = {};

    for (const scenario of REFERENCE_SCENARIOS) {
        scenarios[scenario] = await evaluateScenario({
            entry,
            scenario,
            summary,
            compiled
        });
    }

    return Object.freeze({
        id: entry.id,
        name: entry.name,
        family: entry.family,
        termination,
        functionName: entry.functionName,
        targetBlock: entry.targetBlock,
        knownUnsound: entry.knownUnsound,
        scenarios: Object.freeze(scenarios)
    });
}

export async function evaluateReferenceCatalog(catalog, options) {
    const results = [];

    for (const entry of catalog) {
        try {
            results.push(await evaluateReferenceEntry(entry, options));
        } catch (error) {
            throw new Error(
                `No se pudo evaluar la entrada ${entry.id}: ${error.message}`,
                { cause: error }
            );
        }
    }

    return Object.freeze(results);
}

/**
 * Resumen estable del catálogo, apto para registrarse como línea base.
 */
export function summarizeReferenceResults(results) {
    const scenarios = {};

    for (const scenario of REFERENCE_SCENARIOS) {
        const counts = Object.fromEntries(
            Object.values(ReferenceClassification).map(value => [value, 0])
        );

        for (const result of results) {
            counts[result.scenarios[scenario].classification] += 1;
        }

        scenarios[scenario] = counts;
    }

    const thetaBoth = results.filter(result =>
        REFERENCE_SCENARIOS.every(scenario =>
            result.scenarios[scenario].classification ===
            ReferenceClassification.THETA
        )
    ).length;

    return {
        entries: results.length,
        thetaBoth,
        thetaBothPercent: percent(thetaBoth, results.length),
        scenarios,
        unsound: results
            .filter(result =>
                REFERENCE_SCENARIOS.some(scenario =>
                    result.scenarios[scenario].classification ===
                    ReferenceClassification.UNSOUND
                )
            )
            .map(result => result.id)
    };
}

/**
 * Proyección registrada en `complexity-reference-baseline.json`.
 */
export function createReferenceBaseline(results) {
    return {
        version: 1,
        summary: summarizeReferenceResults(results),
        entries: Object.fromEntries(
            results.map(result => [
                result.id,
                Object.fromEntries(
                    REFERENCE_SCENARIOS.map(scenario => {
                        const item = result.scenarios[scenario];

                        return [
                            scenario,
                            {
                                outcome: item.claim.outcome,
                                notation: item.claim.notation,
                                classification: item.classification
                            }
                        ];
                    })
                )
            ])
        )
    };
}

/**
 * Tablero legible en texto plano.
 */
export function formatReferenceDashboard(results) {
    const summary = summarizeReferenceResults(results);
    const lines = [
        "Catálogo de referencia del analizador de complejidad",
        `Entradas: ${summary.entries} · Θ correcto en ambos escenarios: ` +
            `${summary.thetaBoth} (${summary.thetaBothPercent} %)`,
        ""
    ];

    lines.push(
        pad("Clasificación", 32) + pad("Mejor", 8) + pad("Peor", 8)
    );

    for (const value of Object.values(ReferenceClassification)) {
        lines.push(
            pad(CLASSIFICATION_LABELS[value], 32) +
            pad(String(summary.scenarios.best[value]), 8) +
            pad(String(summary.scenarios.worst[value]), 8)
        );
    }

    lines.push("", "Detalle por entrada (esperado → analizador):");

    for (const result of results) {
        const cells = REFERENCE_SCENARIOS.map(scenario => {
            const item = result.scenarios[scenario];

            return (
                `${scenario === "best" ? "mejor" : "peor"} Θ(${item.expected}) → ` +
                `${item.claim.outcome} ${item.claim.notation} ` +
                `[${CLASSIFICATION_LABELS[item.classification]}]`
            );
        });

        lines.push(
            `- ${result.id} (bloque ${result.targetBlock}): ${cells.join(" · ")}`
        );
    }

    if (summary.unsound.length > 0) {
        lines.push("", `Afirmaciones falsas: ${summary.unsound.join(", ")}`);
    }

    return lines.join("\n");
}

export function classificationLabel(value) {
    return CLASSIFICATION_LABELS[value] ?? value;
}

// ---------------------------------------------------------------------------

export function measurementProfiles(entry, scenario, fixedSize = entry.sizes?.[0]) {
    const input = entry.inputs[scenario];
    const profiles = [{ name: "joint", input, variables: entry.variables }];
    const dimensions = entry.domain?.dimensions ?? [];
    if (dimensions.length > 1) {
        for (const axis of dimensions) {
            const variables = size => Object.fromEntries(dimensions.map(name =>
                [name, name === axis ? size : fixedSize]
            ));
            profiles.push({
                name: axis,
                input: size => input(...Object.values(variables(size))),
                variables
            });
        }
    }
    return profiles;
}

// No promediar los perfiles: una diagonal compatible no compensa una
// contradicción fuera de ella. Un perfil sin evidencia tampoco certifica Θ.
function aggregate(profiles, key) {
    const profile = profiles.find(item => item[key].verdict === "contradiction") ??
        profiles.find(item => item[key].verdict === "unverifiable");
    if (!profile) {
        return profiles[0][key];
    }
    const result = profile[key];
    return { ...result, reason: `[${profile.name}] ${result.reason}` };
}

async function evaluateScenario({ entry, scenario, summary, compiled }) {
    const expectedText = entry.expected[scenario];
    const expected = parseAsymptoticNotation(expectedText);
    const claim = readClaim(summary, entry.functionName, scenario);
    const profiles = [];
    for (const { name, input, variables } of measurementProfiles(entry, scenario)) {
        const measurements = await measureSteps(compiled, { sizes: entry.sizes, input });
        profiles.push(Object.freeze({
            name,
            measurements,
            catalogCheck: checkGrowth({ measurements, notation: expected, variables, direction: "tight" }),
            claimCheck: checkClaim({ claim, measurements, variables })
        }));
    }
    const catalogCheck = aggregate(profiles, "catalogCheck");
    const claimCheck = aggregate(profiles, "claimCheck");
    const symbolic = compareClaim({ claim, expected, entry });

    return Object.freeze({
        expected: expectedText,
        claim,
        measurements: profiles[0].measurements,
        profiles: Object.freeze(profiles),
        catalogCheck,
        claimCheck,
        symbolic,
        classification: classify({ claim, claimCheck, catalogCheck, symbolic })
    });
}

/**
 * Conclusión del analizador para la función y el escenario, tal como la
 * resume la matriz de cobertura existente.
 */
function readClaim(summary, functionName, scenario) {
    const details = summary.functions.find(item =>
        item.name === functionName
    )?.scenarios[scenario];

    return Object.freeze({
        outcome: details?.outcome ?? summary.outcome,
        notation: details?.notation ?? "O(?)",
        confidence: details?.confidence ?? "unknown",
        boundKind: details?.boundKind ?? "unknown",
        unknownCodes: Object.freeze([...(details?.unknownCodes ?? [])]),
        conditions: Object.freeze([...(details?.conditions ?? [])])
    });
}

/**
 * Dirección de la afirmación: Θ, O u Ω. Un resultado condicionado sólo se
 * toma como cota superior: es lo mínimo que afirma bajo sus hipótesis.
 */
function claimDirection(claim) {
    switch (claim.outcome) {
        case "exact":
            return "tight";
        case "upper-bound":
        case "conditional":
            return "upper";
        case "lower-bound":
            return "lower";
        default:
            return null;
    }
}

function checkClaim({ claim, measurements, variables }) {
    if (claim.outcome === "non-terminating") {
        const terminated = measurements.every(item => item.status === "returned");

        return {
            verdict: terminated ? "contradiction" : "unverifiable",
            ratio: Number.NaN,
            reason: terminated
                ? "El analizador afirma no terminación, pero todas las ejecuciones terminaron."
                : "El agotamiento del presupuesto o un error no demuestran no terminación."
        };
    }

    const direction = claimDirection(claim);
    const notation = tryParseAsymptoticNotation(claim.notation);

    if (direction == null || notation == null) {
        return {
            verdict: "not-applicable",
            ratio: Number.NaN,
            reason: null
        };
    }

    return checkGrowth({
        measurements,
        notation,
        variables,
        direction
    });
}

function compareClaim({ claim, expected, entry }) {
    const notation = tryParseAsymptoticNotation(claim.notation);

    if (notation == null || claimDirection(claim) == null) {
        return { comparison: null, relation: "not-applicable" };
    }

    return compareAsymptoticGrowth(notation, expected, entry.domain);
}

function classify({ claim, claimCheck, catalogCheck, symbolic }) {
    if (catalogCheck.verdict !== "consistent" || claimCheck.verdict === "unverifiable") {
        return ReferenceClassification.UNVERIFIABLE;
    }

    if (claim.outcome === "non-terminating") {
        return claimCheck.verdict === "contradiction"
            ? ReferenceClassification.UNSOUND
            : ReferenceClassification.UNKNOWN;
    }

    const direction = claimDirection(claim);

    if (direction == null) {
        return ReferenceClassification.UNKNOWN;
    }

    if (tryParseAsymptoticNotation(claim.notation) == null) {
        return ReferenceClassification.UNKNOWN;
    }

    if (claimCheck.verdict === "contradiction") {
        return ReferenceClassification.UNSOUND;
    }

    // Se han refutado ambas inclusiones en el dominio independiente.
    // Una hipótesis adicional podría restringirlo: no inventarla ni negarla.
    if (symbolic.relation === "incomparable" && claim.conditions.length === 0 && claim.outcome !== "conditional") {
        return ReferenceClassification.UNSOUND;
    }

    if (symbolic.comparison == null) {
        return ReferenceClassification.UNVERIFIABLE;
    }

    const claimsTooLittle =
        direction !== "lower" && symbolic.comparison < 0;
    const claimsTooMuch =
        direction !== "upper" && symbolic.comparison > 0;

    if (claimsTooLittle || claimsTooMuch) {
        return ReferenceClassification.UNSOUND;
    }

    if (direction === "tight") {
        return ReferenceClassification.THETA;
    }

    if (direction === "lower") {
        return ReferenceClassification.LOWER;
    }

    if (claim.outcome === "conditional") {
        return ReferenceClassification.CONDITIONAL;
    }

    return symbolic.comparison === 0
        ? ReferenceClassification.UPPER_TIGHT
        : ReferenceClassification.UPPER_LOOSE;
}

function percent(part, total) {
    return total === 0
        ? 0
        : Math.round((1000 * part) / total) / 10;
}

function pad(text, width) {
    return String(text).padEnd(width, " ");
}
