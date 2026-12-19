// Validación de sólo lectura. Sin --full se usa la campaña corta.
// --seed cambia el inicio para ambas familias; --jobs no afecta al orden.
import { parseArgs } from "node:util";
import { validateComplexity } from "../../test/support/ComplexityValidation.js";

const { values } = parseArgs({
    options: {
        full: { type: "boolean" },
        json: { type: "boolean" },
        seed: { type: "string", default: "1" },
        jobs: { type: "string" }
    }
});

const report = await validateComplexity({
    seed: Number(values.seed), jobs: Number(values.jobs ?? (values.full ? 4 : 1)),
    ...(values.full ? { count: 1500, metaCount: 50 } : {})
});
console.log(values.json ? JSON.stringify(report) : format(report));
if (report.violations.length) process.exitCode = 1;

function ratio(rate) {
    return rate.numerator + "/" + rate.denominator;
}

function format(data) {
    const { seed, count, metaCount } = data.options;
    const lines = [
        "CLRS · Validación integral del análisis (" + data.node + ")",
        "Primera semilla: " + seed + " · diferencial: " + count +
            " · metamórficas: " + metaCount + " por generador"
    ];
    for (const [title, group] of [
        ["Referencias", data.references], ["Variantes", data.variants], ["Transferencia", data.transfer]
    ]) {
        lines.push(title + " · Θ en ambos: " + ratio(group.both) +
            " · escenarios Θ: " + ratio(group.scenarios.accuracy) +
            " · solidez observada: " + ratio(group.scenarios.soundness) +
            " · mediciones: " + group.measurements);
    }
    lines.push("Conservación de Θ en variantes: " + ratio(data.generalization.retained) +
        " · originales distintos: " + data.generalization.originals);
    for (const item of data.transfer.partial) {
        lines.push("  " + item.id + "/" + item.scenario + ": " + item.status +
            " " + item.notation + " · esperado Θ(" + item.expected + ")");
    }
    lines.push("Matriz: " + data.matrix + " casos · controles: " + data.controls + " escenarios");
    for (const [name, group] of Object.entries(data.metamorphic)) {
        lines.push("Reescrituras " + name + " · pares: " + group.pairs +
            " · " + JSON.stringify(group.statuses));
    }
    for (const [name, group] of Object.entries(data.differential)) {
        lines.push(name + " · fuentes distintas: " + group.distinct + "/" + group.seeds +
            " · con contraste: " + group.compared + " · compatibles: " + group.checked +
            " · inconclusos: " + JSON.stringify(group.inconclusive) +
            " · contradicciones: " + group.contradictions + " · errores: " + group.errors);
        for (const failure of group.failures) lines.push("  " + JSON.stringify(failure));
    }
    for (const message of data.violations) lines.push("Incumplimiento: " + message);
    return lines.join("\n");
}
