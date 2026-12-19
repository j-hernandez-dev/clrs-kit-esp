// Informe local de sólo lectura. --strict exige que no haya pérdidas,
// cambios de cota ni conflictos (incluye los controles negativos elegidos).
import { parseArgs } from "node:util";
import { metamorphicCatalog } from "../../test/fixtures/complexity-metamorphic-catalog.js";
import { checkTransformations } from "../../test/support/ComplexityMetamorphic.js";

const { values } = parseArgs({
    options: {
        seed: { type: "string", default: "1" },
        count: { type: "string", default: "0" },
        case: { type: "string" },
        rule: { type: "string" },
        "max-attempts": { type: "string", default: "32" },
        strict: { type: "boolean" },
        json: { type: "boolean" }
    }
});

const options = {
    seed: Number(values.seed), count: Number(values.count),
    maxAttempts: Number(values["max-attempts"]), rule: values.rule
};
const pairs = [];
const groups = {};
for (const entry of metamorphicCatalog(options)) {
    if (values.case != null && values.case !== entry.id) {
        continue;
    }
    for (const pair of await checkTransformations(entry, options)) {
        const totals = groups[pair.group] ??= { pairs: 0 };
        totals.pairs += 1;
        totals[pair.status] = (totals[pair.status] ?? 0) + 1;
        pairs.push(pair);
    }
}
if (pairs.length === 0) {
    throw new Error("No hay pares para la selección indicada. Revisa --case, --rule, --seed y --count.");
}

const labels = {
    stable: "estable", loss: "pérdida", gain: "ganancia", changed: "cambio de cota",
    conflict: "contradicción entre formas", refuted: "refutado por la referencia",
    inconclusive: "inconcluso", incomplete: "ejecución incompleta",
    "different-behavior": "cambio de comportamiento"
};

const groupNames = { reference: "Referencias", adversarial: "Controles", generated: "Generados" };
const scenarioNames = { best: "Mejor caso", worst: "Peor caso", termination: "Terminación" };

function describe(claim) {
    if (typeof claim === "string") {
        return claim;
    }
    const symbol = { exact: "Θ", "lower-bound": "Ω", "upper-bound": "O" }[claim.outcome];
    return symbol && !claim.conditions?.length
        ? claim.notation.replace(/^O/u, symbol)
        : claim.outcome + " " + claim.notation;
}

function format(pair) {
    const lines = [`\n${pair.id} · ${pair.rule}: ${labels[pair.status]}`];
    if (!pair.changes) {
        lines.push(`  ${pair.family} · tamaño ${pair.size} · ${pair.field ?? [pair.before, pair.after].join(" / ")}`);
    }
    for (const [key, item] of Object.entries(pair.changes ?? {})) {
        if (item.status !== "stable") {
            lines.push(`  ${scenarioNames[key]}: ${describe(item.before)} → ${describe(item.after)}` +
                (item.reference ? ` · esperado Θ(${item.reference.expected})` : ""));
        }
    }
    if (pair.reduction) {
        const r = pair.reduction;
        lines.push(`  Reducción: ${r.attempts} intentos, ${r.removedLines} líneas eliminadas` +
            (r.exhausted ? " (límite alcanzado)" : ""));
    }
    if (pair.status !== "inconclusive") {
        const example = pair.reduction ?? pair;
        lines.push("Original:", example.source, "Transformado:", example.variant);
    }
    return lines.join("\n");
}

if (values.json) {
    console.log(JSON.stringify({ version: 1, options, groups, pairs }, null, 2));
} else {
    console.log("CLRS · Pruebas metamórficas y adversariales");
    for (const [group, { pairs: total, ...counts }] of Object.entries(groups)) {
        const details = Object.entries(counts).map(([key, n]) => labels[key] + ": " + n);
        console.log(`${groupNames[group]} · ${total} ${total === 1 ? "par" : "pares"} · ${details.join(" · ")}`);
    }
    for (const pair of pairs.filter(item => item.status !== "stable")) {
        console.log(format(pair));
    }
}
if (pairs.some(pair => !pair.changes || (values.strict && !["stable", "gain"].includes(pair.status)))) {
    process.exitCode = 1;
}
