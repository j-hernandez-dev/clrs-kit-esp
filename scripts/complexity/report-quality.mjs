// npm run report:complexity-quality [-- --json]
// Banco local de sólo lectura. No carga el host de VS Code ni altera las líneas base.
import { classificationLabel } from "../../test/support/ComplexityReferenceEvaluation.js";
import { evaluateBenchmarks } from "../../test/support/ComplexityBenchmarks.js";

const report = await evaluateBenchmarks();

console.log(process.argv.includes("--json") ? JSON.stringify(report, null, 2) : format(report));
if (report.violations.length > 0) {
    process.exitCode = 1;
}

function ratio({ numerator, denominator, percent }) {
    return percent == null ? "sin datos (0/0)" : `${numerator}/${denominator} (${percent} %)`;
}

function termination({ proven, decided, counts }) {
    return [
        `  Terminación local demostrada: ${ratio(proven)} · decisión en cualquier sentido: ${ratio(decided)}`,
        `  No termina: ${counts["non-terminating"]} · condicional: ${counts["may-terminate"]} · desconocida: ${counts.unknown} · no aplica: ${counts["not-applicable"]} · excluida: ${counts.excluded}`
    ];
}

function section(title, group) {
    const { accuracy, coverage, soundness, uncertainty, counts } = group.scenarios;
    return [
        "", title,
        `  Exactitud Θ: mejor ${ratio(group.best.accuracy)} · peor ${ratio(group.worst.accuracy)}`,
        `  Ambos por algoritmo: ${ratio(group.both)} · por escenario: ${ratio(accuracy)}`,
        `  Solidez observada: ${ratio(soundness)} · contradicciones: ${counts.unsound}`,
        `  Cobertura útil: ${ratio(coverage)} · incertidumbre: ${ratio(uncertainty)}`,
        `  Sin determinar: ${counts.unknown} · condicionados: ${counts.conditional} · no verificables: ${counts.unverifiable}`,
        ...Object.entries(group.uncertaintyCodes).slice(0, 3).map(([code, n]) => `    ${code}: ${n}`),
        ...termination(group.termination)
    ];
}

function format({ references, variants, generalization, characterization, controls, performance: perf, violations }) {
    return [
        "CLRS · Calidad del análisis algorítmico",
        ...section("Referencias", references),
        ...section("Variantes", variants),
        "",
        `Generalización · Θ conservada: ${ratio(generalization.retained)} sobre ${generalization.pairs} pares (${generalization.originals} originales distintos)`,
        ...generalization.lost.map(id => `  Pierde Θ: ${id}`),
        ...generalization.gained.map(id => `  Gana Θ: ${id}`),
        "",
        "Matriz de caracterización (fuera de la puntuación)",
        ...termination(characterization.termination),
        "",
        "Controles de auditoría (fuera de la puntuación)",
        ...controls.map(row => {
            const scenario = row.scenario === "best" ? "mejor" : "peor";
            const observed = row.outcome === "exact" ? row.notation.replace(/^O/u, "Θ") : row.notation;
            return `  ${row.id}/${scenario}: ${classificationLabel(row.status)} · esperado Θ(${row.expected}) · recibido ${observed}`;
        }),
        "",
        `Rendimiento local · ${perf.count} análisis · ${perf.node} ${perf.platform}/${perf.arch}`,
        `  Total ${perf.totalMs.toFixed(1)} ms · p50 ${perf.medianMs.toFixed(1)} ms · p95 ${perf.p95Ms.toFixed(1)} ms · máximo ${perf.maxMs.toFixed(1)} ms (${perf.slowest})`,
        ...violations.map(message => `Incumplimiento: ${message}`)
    ].join("\n");
}
