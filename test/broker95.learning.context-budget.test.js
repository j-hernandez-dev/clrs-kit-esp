import assert from "node:assert/strict";
import test from "node:test";
import {
    createBrokerHttpAbortScope,
    measureBrokerLearningPayload,
    readBrokerHttpResponseText
} from "../extension/adapters/BrokerHttpTransport.js";
import { createDeepSeekChatPayload } from "../extension/adapters/DeepSeekBroker95LLMAdapter.js";
import { createGeminiCompletionPayload } from "../extension/adapters/GeminiBroker95LLMAdapter.js";
import { createGroqCompletionPayload } from "../extension/adapters/GroqBroker95LLMAdapter.js";
import { createOllamaChatPayload, OllamaBroker95LLMAdapter } from "../extension/adapters/OllamaBroker95LLMAdapter.js";
import { createOpenAIResponsePayload } from "../extension/adapters/OpenAIBroker95LLMAdapter.js";
import { createOpenAICompatibleChatPayload } from "../extension/adapters/OpenAICompatibleBroker95LLMAdapter.js";
import { createBrokerLLMOperationMessage, createBrokerLLMSystemInstruction } from "../src/broker95/llm/BrokerLLMPrompt.js";
import { BrokerLLMProviderId } from "../src/broker95/llm/BrokerLLMProvider.js";
import { BrokerLLMProviderFailureKind } from "../src/broker95/llm/BrokerLLMProviderNormalization.js";
import { isBrokerLLMRetryableFailure } from "../src/broker95/llm/BrokerLLMResiliencePolicy.js";
import { brokerLearningRequestCorpus } from "./support/broker-learning-request-corpus.js";

const MODEL = "qwen3.5:9b";
const BUILDS = {
    groq: createGroqCompletionPayload,
    gemini: createGeminiCompletionPayload,
    deepseek: createDeepSeekChatPayload,
    ollama: createOllamaChatPayload,
    openai: createOpenAIResponsePayload
};

test("las 107 lecciones y sus reparaciones caben en el presupuesto de cada proveedor", t => {
    const maxima = new Map();
    let total = 0;
    let maxOriginal = 0;
    let maxCompact = 0;

    for (const { request, repair, routeId, lesson } of brokerLearningRequestCorpus(MODEL)) {
        ++total;
        // Reconstruye el mensaje anterior sin los metadatos internos nuevos.
        const legacyPedagogy = { ...request.context.pedagogy };
        delete legacyPedagogy.currentKnowledge;
        const curricular = JSON.stringify({
            operation: request.operation, input: request.input,
            deterministicContext: { ...request.context, pedagogy: legacyPedagogy }
        });
        maxOriginal = Math.max(maxOriginal, Buffer.byteLength(curricular));
        const compactMessage = createBrokerLLMOperationMessage(request);
        maxCompact = Math.max(maxCompact, Buffer.byteLength(compactMessage));
        const compact = JSON.parse(compactMessage);
        const repaired = JSON.parse(createBrokerLLMOperationMessage(repair));
        assert.deepEqual(repaired.input, {
            ...compact.input,
            repair: {
                validationCode: repair.input.repair.validationCode,
                action: "Redacta otra práctica más simple; limita cada requisito y prueba a expectedPractice."
            }
        });
        assert.equal(compact.deterministicContext, undefined);
        assert.equal(compact.input.responseShape, undefined);
        assert.equal(compact.input.learningRouteId, routeId);
        assert.equal(compact.input.lessonObjective, lesson.objective);
        assert.equal(compact.input.expectedPractice, lesson.expectedContract ?? lesson.objective);
        assert.deepEqual(compact.input.currentKnowledge, lesson.introducedKnowledge);
        assert.deepEqual(compact.input.optionalTools, request.input.optionalTools.map(tool => tool.name));
        assert.deepEqual(compact.input.limits, {
            requirements: request.input.pedagogicalDifficulty.maximumRequirements,
            testCases: request.input.pedagogicalDifficulty.maximumTestCases
        });
        const canonical = value => value.normalize("NFD").replace(/\p{Mark}/gu, "").toLowerCase().trim();
        const allowed = new Set([
            ...request.input.accumulatedRouteKnowledge, ...request.input.prerequisiteKnowledge.flatMap(route => route.knowledge)
        ].map(canonical));
        assert.ok(compact.input.previousKnowledge.length <= 9);
        assert.ok(compact.input.previousKnowledge.every(topic => allowed.has(canonical(topic))));
        assert.ok(compact.input.excludedExamples.every(topic => !allowed.has(canonical(topic))));
        const learnedInput = allowed.has("recibir valores mediante leer");
        assert.equal(/todas las pruebas llevan stdin:""/u.test(createBrokerLLMSystemInstruction(request)), !learnedInput);
        for (const provider of Object.values(BrokerLLMProviderId)) {
            const build = BUILDS[provider] ?? createOpenAICompatibleChatPayload;
            for (const operation of [request, repair]) {
                const model = provider === BrokerLLMProviderId.GROQ ? "openai/gpt-oss-120b" : MODEL;
                const body = build(operation, model, provider);
                // Lee el límite del protocolo concreto; no comparte el cálculo
                // de búfer del adaptador ni simula el tamaño de su esquema.
                const reserved = body.max_output_tokens ?? body.max_completion_tokens ?? body.max_tokens ??
                    body.generationConfig?.maxOutputTokens ?? body.options?.num_predict;
                const budget = measureBrokerLearningPayload(body);
                assert.equal(reserved, 2_560);
                assert.ok(budget.estimatedTotal <= 8_192, `${provider}: ${routeId}/${lesson.id}`);
                assert.doesNotMatch(JSON.stringify(body), /BORRADOR_PRIVADO|forbiddenFutureKnowledge|payPotential/u);
                if (provider === BrokerLLMProviderId.OLLAMA) {
                    assert.equal(body.options.num_ctx, 8_192);
                    assert.equal(body.think, false);
                }
                if (!maxima.has(provider) || budget.estimatedTotal > maxima.get(provider).estimatedTotal) {
                    maxima.set(provider, budget);
                }
            }
        }
    }

    assert.equal(total, 107);
    assert.equal(maxima.size, 11);
    t.diagnostic(JSON.stringify({ maxOriginal, maxCompact, providers: Object.fromEntries(maxima) }));
});

test("un objetivo que excede el contexto falla antes de red y no se reintenta", async () => {
    const { source: request } = brokerLearningRequestCorpus(MODEL).next().value;
    const oversized = {
        ...request, input: { ...request.input, lessonObjective: "Objetivo ".repeat(920) }
    };
    const adapter = new OllamaBroker95LLMAdapter({
        configurationService: {
            async resolvePrivateLlmSettings(providerId) {
                return { providerId, model: MODEL, credential: { providerId, kind: "none" } };
            }
        },
        fetch: () => assert.fail("No se debe abrir una conexión para una solicitud fuera del límite.")
    });
    await assert.rejects(adapter.generateContract(oversized), error => {
        assert.equal(error.code, "BROKER95_LLM_LEARNING_CONTEXT_LIMIT");
        assert.equal(isBrokerLLMRetryableFailure(error), false);
        assert.ok(error.diagnostics[0].estimatedTotal > 8_192);
        assert.doesNotMatch(JSON.stringify(error.diagnostics), /Objetivo/u);
        return true;
    });
});

test("el plazo HTTP compartido distingue cancelación, timeout y descarte", async () => {
    const parent = new AbortController();
    parent.abort(new Error("Cancelado por el usuario"));
    const aborted = createBrokerHttpAbortScope(parent.signal, 0);
    assert.equal(aborted.signal.reason, parent.signal.reason);
    assert.equal(aborted.timedOut(), false);
    aborted.dispose();

    const expired = createBrokerHttpAbortScope(null, 0);
    await new Promise(resolve => expired.signal.addEventListener("abort", resolve, { once: true }));
    assert.equal(expired.timedOut(), true);
    expired.dispose();

    const pending = new AbortController();
    const discarded = createBrokerHttpAbortScope(pending.signal, 0);
    discarded.dispose();
    pending.abort();
    assert.equal(discarded.signal.aborted, false);
});

test("las respuestas HTTP no incrementales se acotan en bytes sin cortar Unicode válido", async () => {
    const encoder = new TextEncoder();
    const encoded = encoder.encode("¡Sí! 🧩");
    const chunks = new ReadableStream({
        start(controller) {
            for (const byte of encoded) { controller.enqueue(Uint8Array.of(byte)); }
            controller.close();
        }
    });
    assert.equal(await readBrokerHttpResponseText(new Response(chunks), encoded.length), "¡Sí! 🧩");

    let cancelled = false;
    const tooLarge = new ReadableStream({
        pull(controller) { controller.enqueue(Uint8Array.of(1, 2, 3)); },
        cancel() { cancelled = true; }
    });
    await assert.rejects(readBrokerHttpResponseText(new Response(tooLarge), 5), error => {
        assert.equal(error.code, "BROKER95_LLM_HTTP_BODY_LIMIT");
        const normalized = Object.assign(new Error("Respuesta inválida", { cause: error }),
            { failureKind: BrokerLLMProviderFailureKind.INVALID_RESPONSE });
        assert.equal(isBrokerLLMRetryableFailure(normalized), false);
        return true;
    });
    assert.equal(cancelled, true);
    assert.equal(tooLarge.locked, false);
});
