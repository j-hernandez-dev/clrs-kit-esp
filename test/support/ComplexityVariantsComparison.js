import {
    REFERENCE_SCENARIOS,
    ReferenceClassification,
    classificationLabel
} from "./ComplexityReferenceEvaluation.js";

/**
 * Compara cada variante con la línea base de su original.
 *
 * Una variante se «conserva» si, en cada escenario, obtiene la misma
 * clasificación que el original. Se «pierde» si el original tenía Θ y la
 * variante no; se «gana» en el caso contrario.
 */
export function compareVariantsWithOriginals(catalog, results, referenceBaseline) {
    const rows = results.map(result => {
        const entry = catalog.find(item => item.id === result.id);
        const original = referenceBaseline.entries?.[entry.variantOf] ?? null;
        const scenarios = Object.fromEntries(
            REFERENCE_SCENARIOS.map(scenario => [
                scenario,
                {
                    original: original?.[scenario]?.classification ?? null,
                    variant: result.scenarios[scenario].classification
                }
            ])
        );
        const thetaOriginal = REFERENCE_SCENARIOS.every(scenario =>
            scenarios[scenario].original === ReferenceClassification.THETA
        );
        const thetaVariant = REFERENCE_SCENARIOS.every(scenario =>
            scenarios[scenario].variant === ReferenceClassification.THETA
        );

        return Object.freeze({
            id: result.id,
            variantOf: entry.variantOf,
            rewrite: entry.rewrite,
            scenarios,
            thetaOriginal,
            thetaVariant,
            status:
                thetaOriginal === thetaVariant
                    ? REFERENCE_SCENARIOS.every(scenario =>
                        scenarios[scenario].original === scenarios[scenario].variant
                    )
                        ? "conserved"
                        : "changed"
                    : thetaOriginal
                        ? "lost"
                        : "gained"
        });
    });

    return Object.freeze({
        rows: Object.freeze(rows),
        total: rows.length,
        thetaOriginal: rows.filter(row => row.thetaOriginal).length,
        thetaVariant: rows.filter(row => row.thetaVariant).length,
        conservedTheta: rows.filter(row => row.thetaOriginal && row.thetaVariant).length,
        lost: rows.filter(row => row.status === "lost").map(row => row.id),
        unsound: rows
            .filter(row =>
                REFERENCE_SCENARIOS.some(scenario =>
                    row.scenarios[scenario].variant === ReferenceClassification.UNSOUND
                )
            )
            .map(row => row.id)
    });
}

export function formatVariantComparison(comparison) {
    const lines = [
        "Variantes frente a sus originales",
        `Variantes: ${comparison.total} · originales con Θ en ambos: ${comparison.thetaOriginal} · ` +
            `variantes con Θ en ambos: ${comparison.thetaVariant} · ` +
            `Θ conservado: ${comparison.conservedTheta} de ${comparison.thetaOriginal}`,
        ""
    ];

    for (const row of comparison.rows) {
        const cells = REFERENCE_SCENARIOS.map(scenario => {
            const item = row.scenarios[scenario];

            return `${scenario === "best" ? "mejor" : "peor"} ` +
                `${classificationLabel(item.original)} → ${classificationLabel(item.variant)}`;
        });

        lines.push(`- [${STATUS_LABELS[row.status]}] ${row.id}: ${cells.join(" · ")}`);
    }

    if (comparison.unsound.length > 0) {
        lines.push("", `Afirmaciones falsas: ${comparison.unsound.join(", ")}`);
    }

    return lines.join("\n");
}

const STATUS_LABELS = Object.freeze({
    conserved: "igual",
    changed: "cambia",
    lost: "PIERDE Θ",
    gained: "gana Θ"
});
