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

    return `${multiFile ? `let runtimeSourceIndex_${programKey} = null;

` : ""}function setRuntimeLocation_${programKey}(
    startLine,
    startColumn,
    endLine,
    endColumn,
    debug = true${multiFile ? ",\n    sourceIndex = null" : ""}
) {
    runtimeStartLine_${programKey} = startLine;
    runtimeStartColumn_${programKey} = startColumn;
    runtimeEndLine_${programKey} = endLine;
    runtimeEndColumn_${programKey} = endColumn;${multiFile ? `
    runtimeSourceIndex_${programKey} = sourceIndex;` : ""}
    runtimeLocation_${programKey} = null;

    if (runtimeIsObserved_${programKey} || runtimeGuiContext_${programKey} != null) {
        observeRuntimeLocation_${programKey}(lastRuntimeStep_${programKey}(), debug);
    }
}

/** Dónde está el programa, o null antes de su primera instrucción. */
function currentRuntimeLocation_${programKey}() {
    // Con interfaz gráfica, varias respuestas pueden quedar a medias: cada una tiene la suya.
    return runtimeGuiContext_${programKey}?.getStore()?.location ?? lastRuntimeStep_${programKey}();
}

function lastRuntimeStep_${programKey}() {
    if (runtimeLocation_${programKey} == null && runtimeStartLine_${programKey} != null) {
        runtimeLocation_${programKey} = {
            startLine: runtimeStartLine_${programKey},
            startColumn: runtimeStartColumn_${programKey},
            endLine: runtimeEndLine_${programKey},
            endColumn: runtimeEndColumn_${programKey}${multiFile ? `,
            ...(runtimeSourceIndex_${programKey} == null ? {} : { sourceIndex: runtimeSourceIndex_${programKey} })` : ""}
        };
    }

    return runtimeLocation_${programKey};
}

/** Lo que necesitan la traza, el depurador y los eventos gráficos en cada paso. */
function observeRuntimeLocation_${programKey}(location, debug) {
    const guiContext = runtimeGuiContext_${programKey}?.getStore();

    if (guiContext) { guiContext.location = location; }
    updateRuntimeFrameLocation_${programKey}(location);

    if (
        runtimeTraceCount_${programKey} <
            runtimeTraceLimit_${programKey}
    ) {
        writeRuntimeTrace_${programKey}({
            type: "location",
            location,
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
        handleRuntimeDebug_${programKey}(location);
    }
}

writeRuntimeTrace_${programKey}({ type: "start"${multiFile ? `, sourceNames: ${JSON.stringify(sourceNames)}` : ""} });

try {

`;
}
