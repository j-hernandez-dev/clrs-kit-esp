import { INCLUDED_FILE_STEP, normalizeExecutionFlow } from "../../../src/api/shared/visualization.js";

// Cada revisión del documento retira la traza. Que sea siempre la misma evita
// que React vuelva a calcular una reproducción vacía.
const EMPTY_TRACE = Object.freeze({
    traceId: null,
    status: "idle",
    steps: Object.freeze([]),
    truncated: false,
    maxSteps: 0
});

export function createEmptyExecutionTrace() { return EMPTY_TRACE; }

export function reduceExecutionTrace(
    state,
    message
) {
    if (message?.type === "execution-trace") {
        return message.trace
            ? normalizeTrace(message.trace)
            : createEmptyExecutionTrace();
    }

    if (message?.type !== "execution-event") {
        return state;
    }

    const event = message.event;

    if (event?.type === "start") {
        return normalizeTrace(event.trace);
    }

    if (
        !event ||
        state.traceId == null ||
        event.traceId !== state.traceId
    ) {
        return state;
    }

    switch (event.type) {
        case "step":
            return {
                ...state,
                steps: appendSteps(
                    state.steps,
                    [event.step]
                )
            };

        case "steps":
            return {
                ...state,
                steps: appendSteps(
                    state.steps,
                    event.steps ?? []
                )
            };

        case "truncated":
            return {
                ...state,
                truncated: true,
                maxSteps:
                    event.maxSteps ??
                    state.maxSteps
            };

        case "end":
            return {
                ...state,
                status: event.status,
                truncated:
                    event.truncated ??
                    state.truncated
            };

        default:
            return state;
    }
}

function normalizeTrace(trace) {
    return {
        traceId: trace.traceId ?? null,
        status: trace.status ?? "idle",
        steps:
            (trace.steps ?? [])
                .map(normalizeStep),
        truncated:
            trace.truncated === true,
        maxSteps:
            Number(trace.maxSteps) || 0,
        ...(trace.isTest === true ? { isTest: true } : {})
    };
}

function normalizeStep(step) {
    const flow = normalizeExecutionFlow(step?.flow);
    return {
        index:
            Number.isInteger(step?.index)
                ? step.index
                : 0,
        location: step?.location ? {
            ...step?.location
        } : null,
        ...(typeof step?.sourceName === "string" ? { sourceName: step.sourceName } : {}),
        ...(flow ? { flow } : {})
    };
}

const FUNCTION = "una función CLRS";
// Qué hace el programa en cada figura. La etiqueta ya lleva el código; de ella se
// quita el nombre de la figura, que aquí es el verbo.
const ACTIONS = Object.freeze({
    process: label => "Asignando " + label,
    read: label => "Leyendo " + label.replace(/^Entrada /u, ""),
    write: label => "Escribiendo " + label.replace(/^Salida /u, ""),
    call: label => "Llamando a " + label,
    decision: label => "Evaluando si " + label,
    return: label => "Retornando " + label.replace(/^Retornar /u, ""),
    structure: label => "Declarando " + label.split("\n")[0]
});

/**
 * Lo que ocurre en un paso, con los términos del lenguaje y siempre en gerundio:
 * «Evaluando si x > 1». `node` es su figura en el diagrama.
 */
export function describeExecutionStep(step, node = null) {
    const { kind, functionName } = step?.presentation ?? {};
    const flow = step?.flow;
    const label = node?.label ?? "";
    const loop = label.replace(/^Para /u, "");
    switch (kind) {
        case INCLUDED_FILE_STEP: return `Ejecutando ${step.sourceName?.split("/").at(-1) || "un archivo incluido"}`;
        case "entry": return "Iniciando el programa";
        case "end": return "Finalizando el programa";
        case "function-entry": return "Entrando a " + (functionName ?? FUNCTION);
        case "function-end": return "Saliendo de " + (flow?.functionName ?? FUNCTION);
        case "for-preparation": return `Preparando ciclo para ${loop}`.trim();
        case "for-update": return `Actualizando ciclo para ${loop}`.trim();
        case "loop-decision": return `Evaluando ciclo mientras ${label}`.trim();
        // El valor ya se calculó cuando se conoce la función de la que sale.
        case "return": return ACTIONS.return(label).trim() + (flow?.kind === "return" && flow.functionName ? " desde " + flow.functionName : "");
    }
    switch (flow?.kind) {
        case "wait": return "Esperando un cuadro de diálogo" + (flow.functionName ? ": " + flow.functionName : "");
        case "idle": return flow.reason === "windows" ? "Esperando eventos: la ventana permanece abierta" : "Esperando operaciones pendientes";
        case "enter": return "Entrando a " + (flow.functionName ?? FUNCTION);
        case "return": return "Saliendo de " + (flow.functionName ?? FUNCTION);
        case "resume": return "Reanudando después de " + (flow.functionName ?? "la espera");
        case "paused": return "Esperando al depurador";
    }
    return ACTIONS[node?.type]?.(label) ?? "";
}

// Los números, como en el informe de complejidad.
const COUNT_FORMAT = new Intl.NumberFormat("es-MX");

export function formatStepCount(count) { return COUNT_FORMAT.format(count); }

const AFTER_LIMIT = Object.freeze({
    running: "sigue ejecutándose",
    correct: "siguió hasta terminar",
    error: "siguió y falló más adelante",
    cancelled: "siguió hasta que se detuvo"
});

/** Qué falta en una traza limitada y cómo terminó lo que no se ve, o null si está completa. */
export function describeTraceLimit({ truncated, maxSteps, status, isTest = false }) {
    if (!truncated) { return null; }

    return `Se muestran los primeros ${formatStepCount(maxSteps)} pasos; ` +
        `${isTest ? "la prueba" : "el programa"} ${AFTER_LIMIT[status] ?? "siguió"}.`;
}

function appendSteps(current, incoming) {
    const lastIndex =
        current.at(-1)?.index ?? -1;
    const additions = incoming
        .map(normalizeStep)
        .filter(step =>
            step.index > lastIndex
        );

    return additions.length === 0
        ? current
        : [...current, ...additions];
}
