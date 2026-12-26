// Protocolo local de control, puntos de ruptura y avance del proceso hijo.
import { PURE_STANDARD_FUNCTIONS } from "../../../standard-library/StandardLibraryInvocation.js";
import { buildStandardFunctions } from "./StandardFunctionsSource.js";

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
        // Una escritura concurrente se volverá a leer en el siguiente punto.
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

/**
 * En un programa de varios archivos, cada breakpoint indica además su
 * archivo (`sourceIndex`, ausente en el archivo principal) y solo se detiene
 * en las ubicaciones de ese archivo. Un programa de un solo archivo conserva
 * el depurador original.
 */
export function buildRuntimeDebugger(programKey, { multiFile = false } = {}) {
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
                : null${multiFile ? `,
            sourceIndex: Number.isInteger(candidate?.sourceIndex) && candidate.sourceIndex >= 0
                ? candidate.sourceIndex
                : null` : ""}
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
        logSegments: breakpoint.logSegments${multiFile ? `,
        sourceIndex: breakpoint.sourceIndex` : ""}
    });
}

function currentRuntimeDebugBindings_${programKey}() {
    const bindings = {
        ...readRuntimeGlobalBindings_${programKey}()
    };

    const frame = getRuntimeFrames_${programKey}().at(-1);

    if (frame) {
        Object.assign(
            bindings,
            readRuntimeBindings_${programKey}(
                frame.provider
            ),
            readRuntimeBlockBindings_${programKey}(
                frame.blocks
            ).bindings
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

        case "Access":
            return readCell_${programKey}(
                evaluateRuntimeDebugExpression_${programKey}(
                    {
                        type: "Identifier",
                        name: expression.name
                    },
                    bindings
                ),
                (expression.indexes ?? []).map(index =>
                    evaluateRuntimeDebugExpression_${programKey}(
                        index,
                        bindings
                    )
                ),
                expression.name
            );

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
            const withNull =
                isRuntimeNullLiteral_${programKey}(expression.left) ||
                isRuntimeNullLiteral_${programKey}(expression.right);

            switch (expression.operator) {
                case "+": return add_${programKey}(left, right);
                case "-": return left - right;
                case "*": return left * right;
                case "/": return left / right;
                case "%": return left % right;
                case "^": return left ** right;
                // Como en el programa, comparar con NULO incluye lo que no tiene valor.
                case "==": return withNull ? left == right : left === right;
                case "!=": return withNull ? left != right : left !== right;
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

function isRuntimeNullLiteral_${programKey}(expression) {
    return expression.type === "GroupExpression"
        ? isRuntimeNullLiteral_${programKey}(expression.expression)
        : expression.type === "NullLiteral";
}

function callRuntimeDebugFunction_${programKey}(name, args) {
    const library = runtimeDebugLibrary_${programKey}();

    if (!Object.hasOwn(library, name)) {
        throw new Error(
            "La función «" + name +
            "» no está disponible en expresiones de depuración."
        );
    }

    return library[name](...args);
}

// Las del programa son sólo las que usa; aquí están todas las que no cambian nada.
function runtimeDebugLibrary_${programKey}() {
${indent(buildStandardFunctions(PURE_STANDARD_FUNCTIONS, `values_${programKey}`).source)}
    return { ${PURE_STANDARD_FUNCTIONS.join(", ")} };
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
            return toText_${programKey}(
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
        .filter(breakpoint => breakpoint.line === location.startLine${multiFile ? ` &&
            breakpoint.sourceIndex === (location.sourceIndex ?? null)` : ""});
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
    const stopped = {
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
    };
    let isAnnounced = writeRuntimeTrace_${programKey}(stopped);

    while (true) {
        Atomics.wait(
            runtimeDebugWaitArray_${programKey},
            0,
            0,
            25
        );

        // Otro proceso puede tener el archivo ocupado un momento. Sin este
        // aviso, el editor no sabría que el programa está detenido.
        if (!isAnnounced) {
            isAnnounced = writeRuntimeTrace_${programKey}(stopped);
        }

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

function indent(source) {
    return source.replace(/^(?=.)/gmu, "    ");
}
