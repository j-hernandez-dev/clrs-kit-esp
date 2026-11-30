// @ts-check

// Metadatos mínimos de ejecución, sin referencias nativas ni bindings del usuario.
const KINDS = /** @type {const} */ (["statement", "enter", "return", "wait", "resume", "idle", "paused"]);
const WAIT_REASONS = /** @type {const} */ (["dialog", "windows", "pending"]);

/**
 * @typedef {{
 *   kind: (typeof KINDS)[number],
 *   contextId: number,
 *   frameId?: number,
 *   parentFrameId?: number,
 *   reason?: (typeof WAIT_REASONS)[number],
 *   functionName?: string
 * }} ExecutionFlow
 */

/** @param {unknown} value @returns {ExecutionFlow | null} */
export function normalizeExecutionFlow(value) {
    if (!value) { return null; }
    const event = /** @type {Record<string, unknown>} */ (value);
    const { kind, contextId } = event;
    if (!includes(KINDS, kind) || !positiveInteger(contextId)) { return null; }

    const { frameId, parentFrameId, reason, functionName } = event;
    return {
        kind, contextId,
        ...(positiveInteger(frameId) ? { frameId } : {}),
        ...(positiveInteger(parentFrameId) ? { parentFrameId } : {}),
        ...(includes(WAIT_REASONS, reason) ? { reason } : {}),
        ...(typeof functionName === "string" && /^[A-Za-z_][A-Za-z0-9_]{0,199}$/.test(functionName)
            ? { functionName } : {})
    };
}

/**
 * @template {string} T
 * @param {readonly T[]} values
 * @param {unknown} value
 * @returns {value is T}
 */
function includes(values, value) {
    return /** @type {readonly unknown[]} */ (values).includes(value);
}

/** @param {unknown} value @returns {value is number} */
function positiveInteger(value) {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}
