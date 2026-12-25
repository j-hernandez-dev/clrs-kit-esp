// Emisión acotada de eventos y ubicaciones de código CLRS.

/**
 * @param {string} programKey
 * @param {{ isTestProgram?: boolean }} [options] ver `declareRuntimeState`
 */
export function buildTraceSource(programKey, { isTestProgram = false } = {}) {
    return `function writeRuntimeTrace_${programKey}(event) {
${isTestProgram ? "    $clrs$recordStep?.(event);\n" : ""}    if (runtimeTracePath_${programKey} == null) {
        return true;
    }

    try {
        // Queda abierto: abrirlo en cada paso cuesta mucho más que escribirlo.
        runtimeTraceFile_${programKey} ??= openSync(runtimeTracePath_${programKey}, "a");
        appendFileSync(
            runtimeTraceFile_${programKey},
            JSON.stringify(event) + "\\n",
            "utf8"
        );
        return true;
    } catch {
        // La traza es auxiliar y nunca debe modificar la ejecución del programa.
        return false;
    }
}

function recordRuntimeExecutionFlow_${programKey}(
    kind,
    location,
    functionName,
    frame = null
) {
    if (
        !runtimeIsTraced_${programKey}
    ) {
        return;
    }

    if (
        runtimeTraceCount_${programKey} <
            runtimeTraceLimit_${programKey}
    ) {
        writeRuntimeTrace_${programKey}({
            type: "execution-flow",
            location,
            flow: {
                kind,
                contextId: 1,
                functionName,
                ...(frame ? {
                    frameId: frame.id,
                    ...(frame.parentFrameId ? {
                        parentFrameId: frame.parentFrameId
                    } : {})
                } : {})
            }
        });
        runtimeTraceCount_${programKey} += 1;
    } else if (!runtimeTraceTruncated_${programKey}) {
        runtimeTraceTruncated_${programKey} = true;
        writeRuntimeTrace_${programKey}({
            type: "truncated",
            limit: runtimeTraceLimit_${programKey}
        });
    }
}

function finishRuntimeTrace_${programKey}(status) {
    writeRuntimeTrace_${programKey}({
        type: "end",
        status
    });
}

`;
}

/**
 * En un programa de varios archivos el marcador recibe además el índice del
 * archivo en `runtimeSources`; el archivo principal no lo indica. La traza
 * empieza con los nombres de esos archivos, para que quien la lea sepa a cuál
 * pertenece cada paso. Un programa de un solo archivo conserva el marcador y
 * el inicio originales.
 */
export function buildLocationTracking(programKey, { sourceNames = null } = {}) {
    const multiFile = sourceNames != null;

    return `function setRuntimeLocation_${programKey}(
    startLine,
    startColumn,
    endLine,
    endColumn,
    debug = true${multiFile ? ",\n    sourceIndex = null" : ""}
) {
    runtimeLocation_${programKey} = {
        startLine,
        startColumn,
        endLine,
        endColumn${multiFile ? ",\n        ...(sourceIndex == null ? {} : { sourceIndex })" : ""}
    };
    const guiContext = runtimeGuiContext_${programKey}?.getStore();
    if (guiContext) { guiContext.location = runtimeLocation_${programKey}; }
    updateRuntimeFrameLocation_${programKey}(
        runtimeLocation_${programKey}
    );

    if (
        runtimeTraceCount_${programKey} <
            runtimeTraceLimit_${programKey}
    ) {
        writeRuntimeTrace_${programKey}({
            type: "location",
            location: runtimeLocation_${programKey},
            ...(runtimeGuiFlow_${programKey} ? { flow: runtimeGuiFlow_${programKey}.describe("statement") } : {})
        });
        runtimeTraceCount_${programKey} += 1;
    } else if (!runtimeTraceTruncated_${programKey}) {
        runtimeTraceTruncated_${programKey} = true;
        writeRuntimeTrace_${programKey}({
            type: "truncated",
            limit: runtimeTraceLimit_${programKey}
        });
    }

    if (debug !== false) {
        handleRuntimeDebug_${programKey}(
            runtimeLocation_${programKey}
        );
    }
}

writeRuntimeTrace_${programKey}({ type: "start"${multiFile ? `, sourceNames: ${JSON.stringify(sourceNames)}` : ""} });

try {

`;
}
