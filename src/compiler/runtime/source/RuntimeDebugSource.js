// Protocolo local de control, puntos de ruptura y avance del proceso hijo.
export function buildRuntimeControl(programKey) {
    return `function readRuntimeControl_${programKey}() {
    if (runtimeControlPath_${programKey} == null) {
        return null;
    }

    try {
        const state = JSON.parse(
            readFileSync(
                runtimeControlPath_${programKey},
                "utf8"
            )
        );

        if (
            !Number.isInteger(state?.sequence) ||
            state.sequence <= runtimeControlSequence_${programKey}
        ) {
            return null;
        }

        runtimeControlSequence_${programKey} = state.sequence;
        const nextBreakpoints =
            normalizeRuntimeDebugBreakpoints_${programKey}(
                state.breakpoints
            );

        synchronizeRuntimeDebugHitCounts_${programKey}(
            runtimeDebugBreakpoints_${programKey},
            nextBreakpoints
        );
        runtimeDebugBreakpoints_${programKey} =
            nextBreakpoints;

        if (!runtimeDebugEntryConfigured_${programKey}) {
            runtimeDebugEntryConfigured_${programKey} = true;
            runtimeDebugEntryPending_${programKey} =
                state.stopOnEntry === true;
        }

        return state.command;
    } catch {
        // Una escritura concurrente se volverÃ¡ a leer en el siguiente punto.
        return null;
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

export function buildRuntimeDebugger(programKey) {
    return `function normalizeRuntimeDebugBreakpoints_${programKey}(value) {
    if (!Array.isArray(value)) {
        return [];
    }

    const result = [];
    const identifiers = new Set();

    for (const candidate of value) {
        const legacyLine = Number.isInteger(candidate)
            ? candidate
            : null;
        const line = legacyLine ?? candidate?.line;

        if (!Number.isInteger(line) || line <= 0) {
            continue;
        }

        const id = Number.isInteger(candidate?.id) && candidate.id > 0
            ? candidate.id
            : line;

        if (identifiers.has(id)) {
            continue;
        }

        identifiers.add(id);
        result.push({
            id,
            line,
            column: Number.isInteger(candidate?.column)
                ? candidate.column
                : null,
            condition: candidate?.condition ?? null,
            hitCondition: candidate?.hitCondition ?? null,
            logSegments: Array.isArray(candidate?.logSegments)
                ? candidate.logSegments
                : null
        });
    }

    return result;
}

function synchronizeRuntimeDebugHitCounts_${programKey}(
    previousBreakpoints,
    nextBreakpoints
) {
    const previousFingerprints = new Map(
        previousBreakpoints.map(breakpoint => [
            breakpoint.id,
            runtimeDebugBreakpointFingerprint_${programKey}(
                breakpoint
            )
        ])
    );
    const nextIdentifiers = new Set();

    for (const breakpoint of nextBreakpoints) {
        nextIdentifiers.add(breakpoint.id);
        const previousFingerprint =
            previousFingerprints.get(breakpoint.id);
        const nextFingerprint =
            runtimeDebugBreakpointFingerprint_${programKey}(
                breakpoint
            );

        if (
            previousFingerprint != null &&
            previousFingerprint !== nextFingerprint
        ) {
            runtimeDebugHitCounts_${programKey}
                .delete(breakpoint.id);
        }
    }

    for (const identifier of runtimeDebugHitCounts_${programKey}.keys()) {
        if (!nextIdentifiers.has(identifier)) {
            runtimeDebugHitCounts_${programKey}
                .delete(identifier);
        }
    }
}

function runtimeDebugBreakpointFingerprint_${programKey}(
    breakpoint
) {
    return JSON.stringify({
        line: breakpoint.line,
        column: breakpoint.column,
        condition: breakpoint.condition,
        hitCondition: breakpoint.hitCondition,
        logSegments: breakpoint.logSegments
    });
}

function currentRuntimeDebugBindings_${programKey}() {
    const bindings = {
        ...readRuntimeBindings_${programKey}(
            runtimeGlobalProvider_${programKey}
        )
    };

    const frame = getRuntimeFrames_${programKey}().at(-1);

    if (frame) {
        Object.assign(
            bindings,
            readRuntimeBindings_${programKey}(
                frame.provider
            )
        );
    }

    return bindings;
}

function evaluateRuntimeDebugExpression_${programKey}(
    expression,
    bindings
) {
    switch (expression?.type) {
        case "NumberLiteral":
        case "ScientificLiteral":
            return Number(expression.value);

        case "StringLiteral":
            return String(expression.value);

        case "ArrayExpression":
            return (expression.elements ?? [])
                .map(element =>
                    evaluateRuntimeDebugExpression_${programKey}(
                        element,
                        bindings
                    )
                );

        case "BooleanLiteral":
            return expression.value === true ||
                expression.value === "TRUE";

        case "NullLiteral":
            return null;

        case "Identifier":
            if (
                Object.prototype.hasOwnProperty.call(
                    bindings,
                    expression.name
                )
            ) {
                return bindings[expression.name];
            }

            throw new Error(
                "El identificador «" + expression.name +
                "» no está disponible en este ámbito."
            );

        case "Access": {
            let value =
                evaluateRuntimeDebugExpression_${programKey}(
                    {
                        type: "Identifier",
                        name: expression.name
                    },
                    bindings
                );

            for (const index of expression.indexes ?? []) {
                value = value[
                    evaluateRuntimeDebugExpression_${programKey}(
                        index,
                        bindings
                    )
                ];
            }

            return value;
        }

        case "GroupExpression":
            return evaluateRuntimeDebugExpression_${programKey}(
                expression.expression,
                bindings
            );

        case "LogicalNot":
        case "UnaryExpression": {
            const operand =
                evaluateRuntimeDebugExpression_${programKey}(
                    expression.operand,
                    bindings
                );

            switch (expression.operator) {
                case "!":
                case "Not":
                    return !operand;
                case "+":
                    return +operand;
                case "-":
                    return -operand;
                default:
                    throw new Error(
                        "El operador unario «" + expression.operator +
                        "» no está disponible en el depurador."
                    );
            }
        }

        case "LogicalExpression": {
            const left =
                evaluateRuntimeDebugExpression_${programKey}(
                    expression.left,
                    bindings
                );

            if (expression.operator === "&&") {
                return left &&
                    evaluateRuntimeDebugExpression_${programKey}(
                        expression.right,
                        bindings
                    );
            }

            if (expression.operator === "||") {
                return left ||
                    evaluateRuntimeDebugExpression_${programKey}(
                        expression.right,
                        bindings
                    );
            }

            throw new Error(
                "El operador lógico «" + expression.operator +
                "» no está disponible en el depurador."
            );
        }

        case "BinaryExpression": {
            const left =
                evaluateRuntimeDebugExpression_${programKey}(
                    expression.left,
                    bindings
                );
            const right =
                evaluateRuntimeDebugExpression_${programKey}(
                    expression.right,
                    bindings
                );

            switch (expression.operator) {
                case "+": return left + right;
                case "-": return left - right;
                case "*": return left * right;
                case "/": return left / right;
                case "%": return left % right;
                case "^": return left ** right;
                case "==": return left === right;
                case "!=": return left != right;
                case "<": return left < right;
                case "<=": return left <= right;
                case ">": return left > right;
                case ">=": return left >= right;
                default:
                    throw new Error(
                        "El operador «" + expression.operator +
                        "» no está disponible en el depurador."
                    );
            }
        }

        case "FunctionCall":
            return callRuntimeDebugFunction_${programKey}(
                expression.name,
                (expression.arguments ?? []).map(argument =>
                    evaluateRuntimeDebugExpression_${programKey}(
                        argument,
                        bindings
                    )
                )
            );

        default:
            throw new Error(
                "La expresión contiene una construcción no admitida."
            );
    }
}

function callRuntimeDebugFunction_${programKey}(name, args) {
    const first = args[0];
    const second = args[1];

    switch (name) {
        case "ABS": return Math.abs(first);
        case "MIN": return Math.min(first, second);
        case "MAX": return Math.max(first, second);
        case "REDONDEA": return Math.round(first);
        case "PISO": return Math.floor(first);
        case "RAIZ": return Math.sqrt(first);
        case "RAIZCUB": return Math.cbrt(first);
        case "EXP": return Math.exp(first);
        case "LOGN": return Math.log(first);
        case "LOG10": return Math.log10(first);
        case "LOG2": return Math.log2(first);
        case "SEN": return Math.sin(first);
        case "COS": return Math.cos(first);
        case "TAN": return Math.tan(first);
        case "ARC": return Math.asin(first);
        case "ARCOCOS": return Math.acos(first);
        case "RAD": return first * (Math.PI / 180);
        case "GRAD": return first * (180 / Math.PI);
        case "PI": return Math.PI;
        case "E": return Math.E;
        case "PROM": return first.reduce((sum, item) => sum + item, 0) / first.length;
        case "SUM": return first.reduce((sum, item) => sum + item, 0);
        case "MED": {
            const ordered = [...first].sort((left, right) => left - right);
            const middle = Math.floor(ordered.length / 2);

            return ordered.length % 2 === 0
                ? (ordered[middle - 1] + ordered[middle]) / 2
                : ordered[middle];
        }
        case "VAR": {
            const average = first.reduce((sum, item) => sum + item, 0) / first.length;

            return first.reduce(
                (sum, item) => sum + (item - average) ** 2,
                0
            ) / first.length;
        }
        case "LONG": return first.length;
        case "CAR_EN": return first.charAt(second);
        case "SUBCAD": return first.slice(second, args[2]);
        case "MAYUS": return first.toUpperCase();
        case "MINUS": return first.toLowerCase();
        case "RECORTA": return first.trim();
        case "REEMP": return first.replaceAll(second, args[2]);
        case "DIV": return first.split(second);
        case "ES_CAD_NUM": return !isNaN(first) && String(first).trim() !== "";
        case "ES_VAC": return first.length === 0;
        case "EMP_CON": return first.startsWith(second);
        case "TERM_CON": return first.endsWith(second);
        case "INDICE": return first.indexOf(second);
        case "CONT": return first.includes(second);
        case "COPIA": return first.slice();
        case "UNE": return first.join(second);
        case "ES_NUM": return typeof first === "number";
        case "ES_CAD": return typeof first === "string";
        case "ES_LOG": return typeof first === "boolean";
        case "A_CAD": return first.toString();
        case "A_NUM": return Number(first);
        case "A_LOG": return Boolean(first);
        default:
            throw new Error(
                "La función «" + name +
                "» no está disponible en expresiones de depuración."
            );
    }
}

function matchesRuntimeHitCondition_${programKey}(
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

function formatRuntimeDebugValue_${programKey}(value) {
    if (value === undefined) {
        return "indefinido";
    }

    if (value === null) {
        return "NULO";
    }

    if (value === true) {
        return "VERDAD";
    }

    if (value === false) {
        return "FALSO";
    }

    if (typeof value === "string") {
        return value;
    }

    if (typeof value === "object") {
        try {
            return JSON.stringify(value);
        } catch {
            return String(value);
        }
    }

    return String(value);
}

function renderRuntimeLogpoint_${programKey}(
    segments,
    bindings
) {
    return segments.map(segment => {
        if (segment?.type === "text") {
            return String(segment.value ?? "");
        }

        if (segment?.type !== "expression") {
            return "";
        }

        try {
            return formatRuntimeDebugValue_${programKey}(
                evaluateRuntimeDebugExpression_${programKey}(
                    segment.expression,
                    bindings
                )
            );
        } catch (error) {
            return "<error: " + String(error?.message ?? error) + ">";
        }
    }).join("");
}

function inspectRuntimeDebugBreakpoints_${programKey}(location) {
    const matching = runtimeDebugBreakpoints_${programKey}
        .filter(breakpoint => breakpoint.line === location.startLine);
    const result = {
        breakpointIds: [],
        text: null
    };

    if (matching.length === 0) {
        return result;
    }

    const bindings = currentRuntimeDebugBindings_${programKey}();

    for (const breakpoint of matching) {
        if (breakpoint.condition != null) {
            try {
                if (!evaluateRuntimeDebugExpression_${programKey}(
                    breakpoint.condition,
                    bindings
                )) {
                    continue;
                }
            } catch (error) {
                const message =
                    "No se pudo evaluar la condición del breakpoint " +
                    String(breakpoint.id) + ": " +
                    String(error?.message ?? error);

                writeRuntimeTrace_${programKey}({
                    type: "output",
                    category: "stderr",
                    output: message + "\\n",
                    location,
                    breakpointId: breakpoint.id
                });
                result.breakpointIds.push(breakpoint.id);
                result.text = message;
                continue;
            }
        }

        const hits =
            (runtimeDebugHitCounts_${programKey}.get(
                breakpoint.id
            ) ?? 0) + 1;

        runtimeDebugHitCounts_${programKey}.set(
            breakpoint.id,
            hits
        );

        if (!matchesRuntimeHitCondition_${programKey}(
            breakpoint.hitCondition,
            hits
        )) {
            continue;
        }

        if (Array.isArray(breakpoint.logSegments)) {
            writeRuntimeTrace_${programKey}({
                type: "output",
                category: "console",
                output:
                    renderRuntimeLogpoint_${programKey}(
                        breakpoint.logSegments,
                        bindings
                    ) + "\\n",
                location,
                breakpointId: breakpoint.id
            });
            continue;
        }

        result.breakpointIds.push(breakpoint.id);
    }

    return result;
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

function waitForRuntimeDebug_${programKey}(
    reason,
    location,
    details = {}
) {
    writeRuntimeTrace_${programKey}({
        type: "stopped",
        reason,
        location,
        state: captureRuntimeState_${programKey}(),
        ...(details.breakpointIds?.length > 0
            ? { breakpointIds: details.breakpointIds }
            : {}),
        ...(details.text
            ? { text: details.text }
            : {})
    });

    while (true) {
        Atomics.wait(
            runtimeDebugWaitArray_${programKey},
            0,
            0,
            25
        );

        const command =
            readRuntimeControl_${programKey}();

        if (command === "terminate") {
            terminateRuntimeDebug_${programKey}();
        }

        if (
            command === "continue" ||
            command === "next" ||
            command === "stepIn" ||
            command === "stepOver" ||
            command === "stepOut"
        ) {
            const mode = command === "next"
                ? "stepOver"
                : command;

            runtimeDebugMode_${programKey} = mode;
            runtimeDebugStepPlan_${programKey} =
                mode === "continue"
                    ? null
                    : createRuntimeStepPlan_${programKey}(mode);
            writeRuntimeTrace_${programKey}({
                type: "continued"
            });
            return;
        }
    }
}

function handleRuntimeDebug_${programKey}(location, idle = false) {
    if (runtimeGuiCancellation_${programKey}) { throw runtimeGuiCancellation_${programKey}; }
    if (runtimeControlPath_${programKey} == null) {
        return;
    }

    const command =
        readRuntimeControl_${programKey}();

    if (command === "terminate") {
        terminateRuntimeDebug_${programKey}();
    }

    if (command === "pause") {
        runtimeDebugMode_${programKey} = "pause";
    } else if (
        command === "continue" ||
        command === "next" ||
        command === "stepIn" ||
        command === "stepOver" ||
        command === "stepOut"
    ) {
        const mode = command === "next"
            ? "stepOver"
            : command;

        runtimeDebugMode_${programKey} = mode;
        runtimeDebugStepPlan_${programKey} =
            mode === "continue"
                ? null
                : createRuntimeStepPlan_${programKey}(mode);
    }

    let reason = null;
    let details = {};

    if (runtimeDebugEntryPending_${programKey} && !idle) {
        runtimeDebugEntryPending_${programKey} = false;
        reason = "entry";
    } else if (runtimeDebugMode_${programKey} === "pause") {
        reason = "pause";
    } else if (!idle) {
        const breakpointResult =
            inspectRuntimeDebugBreakpoints_${programKey}(
                location
            );

        if (breakpointResult.breakpointIds.length > 0) {
            reason = "breakpoint";
            details = breakpointResult;
        } else if (shouldStopRuntimeStep_${programKey}()) {
            reason = "step";
        }
    } else if (getRuntimeFrames_${programKey}().length === 0 &&
        runtimeDebugStepPlan_${programKey}?.originDepth > 0 && shouldStopRuntimeStep_${programKey}()) {
        reason = "step";
    }

    if (reason != null) {
        if (idle) { details.text = "Esperando eventos GUI; no hay una nueva instrucción CLRS en ejecución."; }
        runtimeDebugMode_${programKey} = "stopped";
        runtimeDebugStepPlan_${programKey} = null;
        waitForRuntimeDebug_${programKey}(
            reason,
            location,
            details
        );
    }
}

`;
}
