// Tablero del corpus de variantes reservado.
//
// Uso:
//   node scripts/complexity/report-variants-catalog.mjs
//   node scripts/complexity/report-variants-catalog.mjs --write-baseline
//
// Compara cada variante con su original del catálogo de referencia: cuánto
// de lo que el analizador acierta se conserva al escribir el mismo algoritmo
// de otra forma. Con --write-baseline reescribe
// test/fixtures/complexity-variants-baseline.json; revisa siempre su diff.
import { readFile, writeFile } from "node:fs/promises";

import { complexityVariantsCatalog } from "../../test/fixtures/complexity-variants-catalog.js";
import { assertCatalogPrecision } from "../../test/support/ComplexityPrecisionContract.js";
import {
    createReferenceBaseline,
    evaluateReferenceCatalog,
    formatReferenceDashboard
} from "../../test/support/ComplexityReferenceEvaluation.js";
import {
    compareVariantsWithOriginals,
    formatVariantComparison
} from "../../test/support/ComplexityVariantsComparison.js";

const baselineUrl = new URL(
    "../../test/fixtures/complexity-variants-baseline.json",
    import.meta.url
);
const referenceBaselineUrl = new URL(
    "../../test/fixtures/complexity-reference-baseline.json",
    import.meta.url
);
const results = await evaluateReferenceCatalog(complexityVariantsCatalog);
const reference = JSON.parse(await readFile(referenceBaselineUrl, "utf8"));
const comparison = compareVariantsWithOriginals(
    complexityVariantsCatalog,
    results,
    reference
);

console.log(formatReferenceDashboard(results));
console.log("");
console.log(formatVariantComparison(comparison));

if (process.argv.includes("--write-baseline")) {
    assertCatalogPrecision(results, JSON.parse(await readFile(baselineUrl, "utf8")));
    await writeFile(
        baselineUrl,
        JSON.stringify(createReferenceBaseline(results), null, 2) + "\n",
        "utf8"
    );
    console.log("\nLínea base de variantes actualizada.");
}
