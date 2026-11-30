import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { createOllamaChatPayload, OllamaBroker95LLMAdapter } from "../../extension/adapters/OllamaBroker95LLMAdapter.js";
import { measureBrokerLearningPayload } from "../../extension/adapters/BrokerHttpTransport.js";
import { BrokerLearningContractValidator } from "../../src/broker95/contracts/BrokerLearningContractValidator.js";
import { brokerLearningRouteCatalogs } from "../../src/broker95/learning/BrokerLearningRouteCatalogs.js";
import { BROKER_LEARNING_CONTEXT_WINDOW } from "../../src/broker95/llm/BrokerLearningPromptProjection.js";
import { brokerLearningRequestCorpus } from "../../test/support/broker-learning-request-corpus.js";

// Opt-in; no usa la instancia normal del usuario, no descarga ni publica.
const model = process.argv[2];
assert.match(model ?? "", /^[\w./-]+:[\w.-]+$/u, "Indica una etiqueta de modelo instalada en Ollama.");
const selected = process.argv[3] ?? "both";
assert.ok(["first", "largest", "both"].includes(selected));
const corpus = brokerLearningRequestCorpus(model);
const first = corpus.next().value;
let largest = first;
if (selected !== "first") {
    for (const candidate of corpus) {
        if (size(candidate) > size(largest)) { largest = candidate; }
    }
}

const probe = createServer();
probe.listen(0, "127.0.0.1");
await once(probe, "listening");
const address = `127.0.0.1:${probe.address().port}`;
await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
const root = `http://${address}`;
const server = spawn(process.env.CLRS_OLLAMA_EXECUTABLE ?? "ollama", ["serve"], {
    windowsHide: true,
    stdio: "ignore",
    env: {
        ...process.env,
        OLLAMA_HOST: address,
        OLLAMA_NO_CLOUD: "1",
        OLLAMA_KEEP_ALIVE: "0",
        OLLAMA_NUM_PARALLEL: "1",
        OLLAMA_MAX_LOADED_MODELS: "1"
    }
});
let startupError;
server.on("error", error => { startupError = error; });
const stop = () => server.kill();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);

try {
    let tags;
    for (let retry = 0; retry < 50 && !tags; retry++) {
        if (startupError) { throw startupError; }
        if (server.exitCode != null) { throw new Error("La instancia efímera de Ollama terminó antes de iniciar."); }
        try {
            const response = await fetch(`${root}/api/tags`, { redirect: "error", signal: AbortSignal.timeout(500) });
            if (response.ok) { tags = await response.json(); }
        } catch {
            // Espera acotada al servidor propio; no llama a Ollama en su puerto normal.
        }
        if (!tags) { await delay(200); }
    }
    assert.ok(tags?.models?.some(candidate => candidate.name === model), "El modelo debe estar instalado localmente.");

    const adapter = new OllamaBroker95LLMAdapter({
        apiBaseUrl: `${root}/api`,
        timeoutMs: 180_000,
        configurationService: {
            async resolvePrivateLlmSettings(providerId) {
                return { providerId, model, credential: { providerId, kind: "none" } };
            }
        },
        async fetch(url, init) {
            assert.equal(new URL(url).origin, root);
            const response = await globalThis.fetch(url, { ...init, redirect: "error" });
            if (!response.ok && !init.signal.aborted) {
                console.error(`Ollama local respondió HTTP ${response.status}.`);
            }
            return response;
        }
    });
    const validator = new BrokerLearningContractValidator({ catalogs: brokerLearningRouteCatalogs });
    for (const sample of selected === "first" ? [first] : selected === "largest" ? [largest] : [first, largest]) {
        const { outputTokens, contextWindow } = measureBrokerLearningPayload(createOllamaChatPayload(sample.request, model));
        assert.equal(contextWindow, BROKER_LEARNING_CONTEXT_WINDOW);
        console.log(`Comprobando ${model} en ${sample.routeId}/${sample.lesson.id} (${contextWindow} tokens)…`);
        let source = sample.source;
        for (let attempt = 1; attempt <= 2; attempt++) {
            const result = await adapter.generateContract(source);
            const usage = result.usage;
            assert.ok(usage?.inputTokens > 0 && usage.outputTokens > 0);
            assert.ok(usage.inputTokens + outputTokens <= contextWindow);
            assert.ok(usage.totalTokens <= contextWindow);
            let validationCode;
            try {
                validator.validate(result.output, { request: source, lessonId: sample.lesson.id });
            } catch (error) {
                validationCode = error.code ?? "BROKER95_LEARNING_CONTRACT_DRAFT_INVALID";
                if (process.env.CLRS_OLLAMA_SMOKE_DETAILS === "1") {
                    console.log(JSON.stringify({ draft: result.output, diagnostics: error.diagnostics }));
                }
            }
            console.log(JSON.stringify({
                model, routeId: sample.routeId, lessonId: sample.lesson.id, attempt, usage,
                curricularValidation: validationCode ?? "accepted"
            }));
            if (!validationCode) { break; }
            if (attempt === 2) { process.exitCode = 1; break; }
            source = {
                ...source,
                input: { ...source.input, repair: { attempt: 2, validationCode, previousDraft: result.output } }
            };
        }
    }
} finally {
    stop();
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
}

function size(sample) {
    return measureBrokerLearningPayload(createOllamaChatPayload(sample.request, model)).estimatedTotal;
}
