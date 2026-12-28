// Protocolo local de control, puntos de interrupción y avance del proceso hijo.
import { buildRuntimeDebugExpressions } from "./RuntimeDebugExpressionSource.js";

/**
 * El editor escribe en un archivo los puntos de interrupción y las órdenes, con
 * un número que crece: ver `ExecutionControlFileSession`. Todas las órdenes que
 * no se atendieron siguen ahí, así que dos seguidas no se pisan.
 */
export function buildRuntimeControl(programKey) {
    return `function readRuntimeControl_${programKey}() {
    // Leer el archivo en cada instrucción tardaría mucho más que ejecutarla.
    const now = performance.now();

    if (now - runtimeControlReadAt_${programKey} < 10) {
        return;
    }

    runtimeControlReadAt_${programKey} = now;

    let state;

    try {
        state = JSON.parse(readFileSync(runtimeControlPath_${programKey}, "utf8"));
    } catch {
        // Una escritura a medias se vuelve a leer en el siguiente punto.
        return;
    }

    if (state.sequence <= runtimeControlSequence_${programKey}) {
        return;
    }

    runtimeControlSequence_${programKey} = state.sequence;

    for (const { sequence, command } of state.orders) {
        if (sequence > runtimeDebugOrderSequence_${programKey}) {
            runtimeDebugOrderSequence_${programKey} = sequence;
            runtimeDebugOrders_${programKey}.push(command);
        }
    }

    // Un punto que no cambió conserva cuántas veces se alcanzó.
    const known = new Set(runtimeDebugBreakpoints_${programKey}.map(breakpoint => JSON.stringify(breakpoint)));

    for (const breakpoint of state.breakpoints) {
        if (!known.has(JSON.stringify(breakpoint))) {
            runtimeDebugHitCounts_${programKey}.delete(breakpoint.id);
        }
    }

    runtimeDebugBreakpoints_${programKey} = state.breakpoints;

    if (!runtimeDebugEntryConfigured_${programKey}) {
        runtimeDebugEntryConfigured_${programKey} = true;
        runtimeDebugEntryPending_${programKey} = state.stopOnEntry === true;
    }
}

function terminateRuntimeDebug_${programKey}() {
    if (runtimeGuiTerminate_${programKey}) {
        runtimeGuiCancellation_${programKey} ??= runtimeGuiTerminate_${programKey}();
        throw runtimeGuiCancellation_${programKey};
    }
    finishRuntimeTrace_${programKey}("cancelled");
    process.exit(0);
}

`;
}

/**
 * @param {string} programKey
 * @param {{ multiFile?: boolean, memory?: boolean }} [options]
 * `multiFile`: el programa tiene varios archivos, y cada punto es de uno. Con uno solo no se menciona.
 * `memory`: puede tener punteros.
 */
export function buildRuntimeDebugger(programKey, { multiFile = false, memory = false } = {}) {
    return `${buildRuntimeDebugExpressions(programKey, { memory })}function matchesRuntimeHitCondition_${programKey}(
    condition,
    count
) {
    if (condition == null) {
        return true;
    }

    switch (condition.operator) {
        case "=":
        case "==":
        case "===": return count === condition.value;
        case ">": return count > condition.value;
        case ">=": return count >= condition.value;
        case "<": return count < condition.value;
        case "<=": return count <= condition.value;
        case "%": return condition.value > 0 && count % condition.value === 0;
        default: return false;
    }
}

/** Cuenta los puntos de esta línea, escribe los mensajes de registro y dice en cuáles hay que detenerse. */
function inspectRuntimeDebugBreakpoints_${programKey}(location) {
    const matching = runtimeDebugBreakpoints_${programKey}.filter(breakpoint => breakpoint.line === location.startLine${multiFile
        ? " &&\n        breakpoint.sourceIndex === location.sourceIndex" : ""});
    const breakpointIds = [];
    let text = null;

    if (matching.length === 0) {
        return { breakpointIds, text };
    }

    const bindings = currentRuntimeDebugBindings_${programKey}();
    const output = (breakpoint, category, message) => writeRuntimeTrace_${programKey}({
        type: "output", category, output: message + "\\n", location, breakpointId: breakpoint.id
    });

    for (const breakpoint of matching) {
        try {
            if (breakpoint.condition != null &&
                !evaluateRuntimeDebugExpression_${programKey}(breakpoint.condition, bindings)) {
                continue;
            }
        } catch (error) {
            text = "No se pudo evaluar la condición del punto de interrupción de la línea " +
                breakpoint.line + ": " + String(error?.message ?? error);
            output(breakpoint, "stderr", text);
            breakpointIds.push(breakpoint.id);
            continue;
        }

        const hits = (runtimeDebugHitCounts_${programKey}.get(breakpoint.id) ?? 0) + 1;

        runtimeDebugHitCounts_${programKey}.set(breakpoint.id, hits);

        if (!matchesRuntimeHitCondition_${programKey}(breakpoint.hitCondition, hits)) {
            continue;
        }

        if (breakpoint.logSegments == null) {
            breakpointIds.push(breakpoint.id);
        } else {
            output(breakpoint, "console", renderRuntimeLogpoint_${programKey}(breakpoint.logSegments, bindings));
        }
    }

    return { breakpointIds, text };
}

function createRuntimeStepPlan_${programKey}(mode) {
    const frame = getRuntimeFrames_${programKey}().at(-1);

    return {
        mode,
        originDepth: getRuntimeFrames_${programKey}().length,
        context: runtimeGuiContext_${programKey}?.getStore() ?? null,
        originFrameId: frame?.id ?? null
    };
}

function shouldStopRuntimeStep_${programKey}() {
    const plan = runtimeDebugStepPlan_${programKey};

    if (plan == null) {
        return false;
    }

    const depth = getRuntimeFrames_${programKey}().length;
    const frame = getRuntimeFrames_${programKey}().at(-1);

    if (plan.mode === "stepIn") {
        return true;
    }

    // Desde la espera GUI, el siguiente paso sólo puede ser una instrucción de
    // un callback nuevo. No fabricar pasos sobre ticks internos de GTK.
    if (runtimeGuiContext_${programKey} && plan.originDepth === 0) { return depth > 0; }

    if (plan.context !== (runtimeGuiContext_${programKey}?.getStore() ?? null)) { return false; }

    if (plan.mode === "stepOver") {
        return depth < plan.originDepth ||
            (
                depth === plan.originDepth &&
                (frame?.id ?? null) === plan.originFrameId
            );
    }

    if (plan.mode === "stepOut") {
        return plan.originDepth > 0 &&
            depth < plan.originDepth;
    }

    return false;
}

function waitForRuntimeDebug_${programKey}(reason, location, { breakpointIds, text }) {
    const stopped = {
        type: "stopped",
        reason,
        location,
        state: captureRuntimeState_${programKey}(),
        ...(breakpointIds.length > 0 ? { breakpointIds } : {}),
        ...(text == null ? {} : { text })
    };
    let isAnnounced = writeRuntimeTrace_${programKey}(stopped);

    while (true) {
        Atomics.wait(runtimeDebugWaitArray_${programKey}, 0, 0, 25);

        // Otro proceso puede tener el archivo ocupado un momento. Sin este
        // aviso, el editor no sabría que el programa está detenido.
        if (!isAnnounced) {
            isAnnounced = writeRuntimeTrace_${programKey}(stopped);
        }

        readRuntimeControl_${programKey}();

        while (runtimeDebugOrders_${programKey}.length > 0) {
            const command = runtimeDebugOrders_${programKey}.shift();

            if (command === "terminate") { terminateRuntimeDebug_${programKey}(); }
            // Ya está detenido: otra pausa no cambia nada.
            if (command === "pause") { continue; }

            runtimeDebugStepPlan_${programKey} = command === "continue"
                ? null
                : createRuntimeStepPlan_${programKey}(command);
            writeRuntimeTrace_${programKey}({ type: "continued" });
            return;
        }
    }
}

/** \`idle\`: un programa gráfico que espera eventos, sin ninguna instrucción en curso. */
function handleRuntimeDebug_${programKey}(location, idle = false) {
    if (runtimeGuiCancellation_${programKey}) { throw runtimeGuiCancellation_${programKey}; }
    if (runtimeControlPath_${programKey} == null) { return; }

    let isPaused = false;

    readRuntimeControl_${programKey}();

    // Las órdenes de avanzar son para un programa detenido: aquí sobran.
    for (const command of runtimeDebugOrders_${programKey}.splice(0)) {
        if (command === "terminate") { terminateRuntimeDebug_${programKey}(); }
        if (command === "pause") { isPaused = true; }
    }

    // Se cuentan siempre: un mensaje de registro no depende de por qué se detenga el programa.
    const found = idle ? { breakpointIds: [], text: null } : inspectRuntimeDebugBreakpoints_${programKey}(location);
    let reason = null;

    if (runtimeDebugEntryPending_${programKey} && !idle) {
        runtimeDebugEntryPending_${programKey} = false;
        reason = "entry";
    } else if (isPaused) {
        reason = "pause";
    } else if (found.breakpointIds.length > 0) {
        reason = "breakpoint";
    } else if ((!idle || (getRuntimeFrames_${programKey}().length === 0 && runtimeDebugStepPlan_${programKey}?.originDepth > 0)) &&
        shouldStopRuntimeStep_${programKey}()) {
        reason = "step";
    }

    if (reason == null) { return; }
    if (idle) { found.text = "Esperando eventos GUI; no hay una nueva instrucción CLRS en ejecución."; }
    runtimeDebugStepPlan_${programKey} = null;
    waitForRuntimeDebug_${programKey}(reason, location, found);
}

`;
}
