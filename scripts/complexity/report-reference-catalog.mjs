// Tablero del catálogo de referencia del analizador de complejidad.
//
// Uso:
//   npm run report:complexity-reference
//   npm run report:complexity-reference -- --write-baseline
//
// Sin opciones imprime el tablero y las diferencias con la línea base
// registrada. Con --write-baseline reescribe
// test/fixtures/complexity-reference-baseline.json; revisa siempre su diff.
import { readFile, writeFile } from "node:fs/promises";

import { complexityReferenceCatalog } from "../../test/fixtures/complexity-reference-catalog.js";
import { assertCatalogPrecision } from "../../test/support/ComplexityPrecisionContract.js";
import {
    createReferenceBaseline,
    evaluateReferenceCatalog,
    formatReferenceDashboard,
    REFERENCE_SCENARIOS
} from "../../test/support/ComplexityReferenceEvaluation.js";

const baselineUrl = new URL(
    "../../test/fixtures/complexity-reference-baseline.json",
    import.meta.url
);
const writeBaseline = process.argv.includes("--write-baseline");
const results = await evaluateReferenceCatalog(complexityReferenceCatalog);
const baseline = createReferenceBaseline(results);

console.log(formatReferenceDashboard(results));

if (writeBaseline) {
    assertCatalogPrecision(results, JSON.parse(await readFile(baselineUrl, "utf8")));
    await writeFile(
        baselineUrl,
        JSON.stringify(baseline, null, 2) + "\n",
        "utf8"
    );
    console.log("\nLínea base actualizada.");
} else {
    const previous = await readPreviousBaseline();
    const changes = previous == null
        ? []
        : describeChanges(previous, baseline);

    console.log(
        previous == null
            ? "\nNo existe una línea base registrada."
            : changes.length === 0
                ? "\nSin cambios respecto a la línea base."
                : `\nCambios respecto a la línea base:\n${changes.join("\n")}`
    );
}

async function readPreviousBaseline() {
    try {
        return JSON.parse(await readFile(baselineUrl, "utf8"));
    } catch (error) {
        if (error?.code === "ENOENT") {
            return null;
        }

        throw error;
    }
}

function describeChanges(previous, current) {
    const changes = [];
    const identifiers = new Set([
        ...Object.keys(previous.entries ?? {}),
        ...Object.keys(current.entries)
    ]);

    for (const id of identifiers) {
        for (const scenario of REFERENCE_SCENARIOS) {
            const before = previous.entries?.[id]?.[scenario];
            const after = current.entries[id]?.[scenario];

            if (JSON.stringify(before) !== JSON.stringify(after)) {
                changes.push(
                    `- ${id}/${scenario}: ${format(before)} → ${format(after)}`
                );
            }
        }
    }

    return changes;
}

function format(item) {
    return item == null
        ? "(sin registro)"
        : `${item.outcome} ${item.notation} [${item.classification}]`;
}
