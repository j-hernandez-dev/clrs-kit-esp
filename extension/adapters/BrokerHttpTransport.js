import {
    BROKER_LEARNING_CONTEXT_WINDOW,
    BrokerLLMProtocolError,
    isBrokerLearningGeneration
} from "../../src/api/host/broker95-llm.js";

const utf8 = new TextEncoder();
const MAX_HTTP_JSON_BYTES = 4 * 1_024 * 1_024;

// Margen para la plantilla del chat y los marcadores del tokenizer.
// Se cuenta en bytes UTF-8 conservadoramente el texto que ve el modelo y
// el esquema, no los escapes que el transporte añade para serializarlos.
const CHAT_TEMPLATE_MARGIN = 512;

export function measureBrokerLearningPayload(payload) {
    const wireBytes = utf8.encode(JSON.stringify(payload)).length;
    const textParts = payload.messages?.map(message => message.content) ??
        (payload.contents ? [
            ...payload.systemInstruction.parts.map(part => part.text),
            ...payload.contents.flatMap(message => message.parts.map(part => part.text))
        ] : [payload.instructions, payload.input]);
    const schema = payload.text?.format?.schema ?? payload.response_format?.json_schema?.schema ??
        payload.generationConfig?.responseJsonSchema ?? payload.generationConfig?.responseSchema ??
        (typeof payload.format === "object" ? payload.format : null);
    const promptBytes = textParts.reduce((total, part) => total + utf8.encode(part).length, 0) +
        (schema ? utf8.encode(JSON.stringify(schema)).length : 0);
    const outputTokens = payload.max_output_tokens ?? payload.max_completion_tokens ?? payload.max_tokens ??
        payload.generationConfig?.maxOutputTokens ?? payload.options?.num_predict;
    return Object.freeze({
        wireBytes,
        promptBytes,
        outputTokens,
        contextWindow: BROKER_LEARNING_CONTEXT_WINDOW,
        estimatedTotal: promptBytes + outputTokens + CHAT_TEMPLATE_MARGIN
    });
}

export function finalizeBrokerCompletionPayload(request, payload) {
    if (isBrokerLearningGeneration(request)) {
        const budget = measureBrokerLearningPayload(payload);
        if (!Number.isSafeInteger(budget.outputTokens) || budget.outputTokens <= 0) {
            throw BrokerLLMProtocolError.invalidPort();
        }
        if (budget.estimatedTotal > budget.contextWindow) {
            throw new BrokerLLMProtocolError(
                "BROKER.95 learning request exceeded the wire context budget.",
                "La solicitud de Aprendizaje supera el presupuesto de contexto de CIPHER.",
                "BROKER95_LLM_LEARNING_CONTEXT_LIMIT",
                { diagnostics: [budget] }
            );
        }
    }

    return Object.freeze(payload);
}

/**
 * Lee JSON HTTP no transmitido incrementalmente, acotando bytes antes de
 * acumular el cuerpo. SSE/NDJSON tienen sus propios lectores y límites.
 */
export async function readBrokerHttpResponseText(response, maxBytes = MAX_HTTP_JSON_BYTES) {
    if (!response?.body?.getReader) {
        // Compatibilidad con respuestas sin cuerpo (y transportes de prueba).
        const text = await response.text();
        if (utf8.encode(text).length > maxBytes) { throw bodyLimit(); }
        return text;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parts = [];
    let bytes = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) { break; }
            bytes += value.byteLength;
            if (bytes > maxBytes) {
                // No se espera el ACK remoto al cancelar una respuesta inválida.
                void reader.cancel().catch(() => {});
                throw bodyLimit();
            }
            parts.push(decoder.decode(value, { stream: true }));
        }
        return parts.join("") + decoder.decode();
    } finally {
        reader.releaseLock();
    }
}

function bodyLimit() {
    const error = new RangeError("BROKER.95 LLM HTTP body exceeded its byte limit.");
    error.code = "BROKER95_LLM_HTTP_BODY_LIMIT";
    return error;
}

/** Mantiene el plazo y la cancelación activos durante la lectura del cuerpo. */
export function createBrokerHttpAbortScope(parentSignal, timeoutMs) {
    const controller = new AbortController();
    let didTimeout = false;
    const abortFromParent = () => controller.abort(parentSignal.reason);

    if (parentSignal?.aborted) {
        abortFromParent();
    } else {
        parentSignal?.addEventListener("abort", abortFromParent, { once: true });
    }

    const timer = controller.signal.aborted ? null : setTimeout(() => {
        if (!controller.signal.aborted) {
            didTimeout = true;
            controller.abort();
        }
    }, timeoutMs);

    return Object.freeze({
        signal: controller.signal,
        timedOut: () => didTimeout,
        dispose() {
            if (timer != null) { clearTimeout(timer); }
            parentSignal?.removeEventListener("abort", abortFromParent);
        }
    });
}
