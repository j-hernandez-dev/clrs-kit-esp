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
    return scenario.conclusion?.proof?.evidence.filter(
        line => !scenario.recurrence?.evidence.includes(line)
    ) ?? [];
}

export function countCalls(traces) {
    return traces.reduce(
        (count, trace) =>
            count + 1 + countCalls(trace.children),
        0
    );
}

export function traceResultLabel(result) {
    return result.status === "resolved"
        ? result.notation
        : "Sin resolver";
}

/** Avisos sobre los argumentos de una llamada propagada. */
export function traceNotes(step) {
    const ignored = step.transfer?.ignoredMissing ?? [];
    const relevant = step.missing.filter(parameter =>
        !ignored.includes(parameter)
    );
    const notes = [];

    if (relevant.length > 0) {
        notes.push({
            kind: "warning",
            text: `Faltan argumentos relevantes para: ${relevant.join(", ")}.`
        });
    }
    if (ignored.length > 0) {
        notes.push({
            kind: "note",
            text: `Los argumentos ausentes para ${ignored.join(", ")} no intervienen en el orden propagado.`
        });
    }
    if (step.extraArguments.length > 0) {
        notes.push({
            kind: "note",
            text: "La llamada incluye argumentos adicionales que no intervienen en este costo."
        });
    }

    return notes;
}
