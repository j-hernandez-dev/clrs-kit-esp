/** Textos que comparten la vista del informe y su PDF. */
export const SCENARIO_LABELS = Object.freeze({
    best: "Mejor caso",
    worst: "Peor caso"
});

export function statusLabel(status) {
    switch (status) {
        case "known":
            return "Resultado disponible";
        case "conditional":
            return "Bajo condiciones";
        case "partial":
            return "Parcial";
        default:
            return "No determinado";
    }
}

export function proofStatusLabel(status) {
    switch (status) {
        case "verified":
            return "demostrado";
        case "conditional":
            return "condicionado";
        case "partial":
            return "parcial";
        default:
            return "sin demostrar";
    }
}

export function confidenceLabel(confidence) {
    switch (confidence) {
        case "exact":
            return "ajustada";
        case "upper-bound":
            return "cota superior";
        case "lower-bound":
            return "cota inferior";
        case "syntactic-bound":
            return "cota estructural";
        default:
            return "no concluyente";
    }
}

export function boundKindLabel(boundKind) {
    switch (boundKind) {
        case "tight":
            return "superior e inferior";
        case "upper":
            return "sólo superior";
        case "lower":
            return "sólo inferior";
        default:
            return "no determinado";
    }
}

export function recurrenceLabel(recurrence) {
    if (recurrence.status === "unsupported") {
        return "no resuelta";
    }

    return recurrence.tight ? "ajustada" : "cota superior";
}

/** De qué escenario viene una cota y qué condiciones exige. */
export function boundOriginLabel(side) {
    if (side.from == null) {
        return "";
    }

    const origin = side.from === "worst"
        ? "(del peor caso)"
        : "(del mejor caso)";

    return side.conditions.length > 0
        ? `${origin} si: ${side.conditions.join("; ")}`
        : origin;
}

/** Evidencia del resultado que la recurrencia no repite. */
export function proofEvidence(scenario) {
    return scenario.conclusion.proof.evidence.filter(
        line => !scenario.recurrence?.evidence.includes(line)
    );
}

/** Cuántas llamadas muestra una traza. El primer paso es la propia función. */
export function traceCallsLabel({ traces }) {
    return callsLabel(countCalls(traces) - traces.length);
}

/** Las llamadas que tiene en el código una relación del grafo, si son varias. */
export function repeatedCallsLabel({ calls }) {
    return calls > 1 ? `(${callsLabel(calls)})` : "";
}

function callsLabel(count) {
    return count === 1 ? "1 llamada" : `${count} llamadas`;
}

function countCalls(steps) {
    return steps.reduce((count, step) => count + 1 + countCalls(step.children), 0);
}

export function traceResultLabel(result) {
    return result.status === "resolved"
        ? result.notation
        : "Sin resolver";
}

/** Avisos sobre los argumentos de una llamada propagada y sobre lo que no muestra. */
export function traceNotes(step) {
    const notes = [];
    const add = (condition, kind, text) => {
        if (condition) {
            notes.push({ kind, text });
        }
    };

    add(step.missing.length > 0, "warning", `Faltan argumentos relevantes para: ${step.missing.join(", ")}.`);
    add(
        step.ignoredMissing.length > 0, "note",
        `Los argumentos ausentes para ${step.ignoredMissing.join(", ")} no intervienen en el orden propagado.`
    );
    add(
        step.hasExtraArguments, "note",
        "La llamada incluye argumentos adicionales que no intervienen en este costo."
    );
    add(step.cut === "repeated", "note", "Sus llamadas ya aparecen en otro paso.");
    add(step.cut === "limit", "note", `Las llamadas que faltan están en el informe de ${step.functionName}.`);

    return notes;
}
