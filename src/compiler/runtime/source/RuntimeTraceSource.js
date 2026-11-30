// Emisión acotada de eventos, cobertura y ubicaciones de código CLRS.
export function buildTraceSource(programKey) {
    return `function writeRuntimeTrace_${programKey}(event) {
    if (runtimeTracePath_${programKey} == null) {
        return;
    }

    try {
        appendFileSync(
            runtimeTracePath_${programKey},
            JSON.stringify(event) + "\\n",
            "utf8"
        );
    } catch {
        // La traza es auxiliar y nunca debe modificar la ejecución del programa.
    }
}

function recordRuntimeExecutionFlow_${programKey}(
    kind,
    location,
    functionName,
    frame = null
) {
    if (
        runtimeTracePath_${programKey} == null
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

function recordRuntimeCoverage_${programKey}(point) {
    if (
        runtimeTracePath_${programKey} == null ||
        point == null ||
        typeof point !== "object"
    ) {
        return;
    }

    if (
        runtimeCoverageCount_${programKey} <
            runtimeCoverageLimit_${programKey}
    ) {
        writeRuntimeTrace_${programKey}({
            type: "coverage",
            ...point
        });
        runtimeCoverageCount_${programKey} += 1;
        return;
    }

    if (!runtimeCoverageTruncated_${programKey}) {
        runtimeCoverageTruncated_${programKey} = true;
        writeRuntimeTrace_${programKey}({
            type: "coverage-truncated",
            limit: runtimeCoverageLimit_${programKey}
        });
    }
}

function recordRuntimeCoverageCondition_${programKey}(
    point,
    value
) {
    recordRuntimeCoverage_${programKey}({
        ...point,
        outcome: Boolean(value)
    });

    return value;
}

function finishRuntimeTrace_${programKey}(status) {
    writeRuntimeTrace_${programKey}({
        type: "end",
        status,
        ...(
            process.env.CLRS_TEST_DEBUG === "1"
                ? { awaitProcess: true }
                : {}
        )
    });
}

`;
}

export function buildLocationTracking(programKey) {
    return `function setRuntimeLocation_${programKey}(
    startLine,
    startColumn,
    endLine,
    endColumn,
    debug = true
) {
    runtimeLocation_${programKey} = {
        startLine,
        startColumn,
        endLine,
        endColumn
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

writeRuntimeTrace_${programKey}({ type: "start" });

try {

`;
}
