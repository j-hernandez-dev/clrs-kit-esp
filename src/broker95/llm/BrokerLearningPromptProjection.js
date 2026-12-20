import { ENTRY_FUNCTION_NAME, StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { BrokerLLMOperation, BrokerLLMProtocolError } from "./BrokerLLMProtocol.js";
import { BROKER_LEARNING_CONTRACT_GENERATION_MODE } from "../contracts/BrokerContractGenerationRequest.js";

export const BROKER_LEARNING_CONTEXT_WINDOW = 8_192;

const utf8 = new TextEncoder();
const MAX_PREVIOUS_BYTES = 420;
const MAX_EXCLUDED_BYTES = 120;
const MAX_CURRENT_BYTES = 1_650;
const STOP_WORDS = new Set(("para como cuando entre sobre puede una uno unos unas este esta estas eso " +
    "desde donde solo cada manera forma usando usar realizar identificar reconocer comprender hacer " +
    "distinguir programa programas ejercicio problema ejemplo").split(" "));
const FOUNDATIONS = [
    /\bescribir\b/u, /\bleer\b/u, /\basigna(?:cion|r)\b/u,
    /\bcondicion(?:al|ales)?\b/u, /\b(mientras|ciclo|bucle)\b/u,
    /\barreglos?\b/u, /\b(retornar|funciones)\b/u
];

export function isBrokerLearningGeneration(request) {
    return request?.operation === BrokerLLMOperation.GENERATE_CONTRACT &&
        request.input?.generationMode === BROKER_LEARNING_CONTRACT_GENERATION_MODE;
}

/**
 * Exclusivamente para la entrega al proveedor. Nada escrito aquí sustituye
 * el currículo completo que el Host usa para validar la respuesta.
 */
export function projectBrokerLearningPrompt(request) {
    const input = request.input;
    if (input.clientPolicy !== "anonymous" ||
        typeof input.lessonObjective !== "string" || !input.lessonObjective.trim() ||
        typeof input.expectedPractice !== "string" || !input.expectedPractice.trim()) {
        throw BrokerLLMProtocolError.invalidRequest("learning.pedagogy");
    }
    if (input.repair != null && !/^BROKER95_[A-Z0-9_]{1,120}$/u.test(input.repair.validationCode ?? "")) {
        throw BrokerLLMProtocolError.invalidRequest("learning.repair");
    }

    const accumulated = uniqueKnowledge(input.accumulatedRouteKnowledge);
    const prerequisites = uniqueKnowledge((input.prerequisiteKnowledge ?? []).flatMap(route => route.knowledge));
    const all = uniqueKnowledge([...prerequisites, ...accumulated]);
    const known = new Set(all.map(normalized));
    const current = uniqueKnowledge(request.context?.pedagogy?.currentKnowledge);
    if (current.length === 0 || current.some(topic => !known.has(normalized(topic))) ||
        encodedLength(current) > MAX_CURRENT_BYTES) {
        throw BrokerLLMProtocolError.invalidRequest("learning.currentKnowledge");
    }

    const currentSet = new Set(current.map(normalized));
    const older = all.filter(topic => !currentSet.has(normalized(topic)));
    const targets = new Set(vocabulary([input.lessonObjective, input.expectedPractice, ...current].join(" ")));
    const relevant = older.map((topic, index) => ({
        topic,
        index,
        score: vocabulary(topic).filter(term => targets.has(term)).length
    })).sort((a, b) => b.score - a.score || b.index - a.index);
    const foundations = FOUNDATIONS.map(pattern =>
        older.find(topic => pattern.test(normalized(topic)))).filter(Boolean);
    const previous = selectWithin(uniqueKnowledge([
        ...foundations.slice(0, 2),
        ...relevant.filter(item => item.score > 0).slice(0, 4).map(item => item.topic),
        ...foundations.slice(2),
        ...relevant.slice(0, 4).map(item => item.topic)
    ]), MAX_PREVIOUS_BYTES, 9);
    const excludedExamples = selectWithin(uniqueKnowledge(input.forbiddenFutureKnowledge)
        .filter(topic => !known.has(normalized(topic))), MAX_EXCLUDED_BYTES, 3);

    return Object.freeze({
        projection: "learning-compact-v1",
        learningRouteId: input.learningRouteId,
        category: input.category.categoryId,
        lessonObjective: input.lessonObjective,
        expectedPractice: input.expectedPractice,
        currentKnowledge: Object.freeze(current),
        previousKnowledge: previous,
        excludedExamples,
        limits: Object.freeze({
            requirements: input.pedagogicalDifficulty.maximumRequirements,
            testCases: input.pedagogicalDifficulty.maximumTestCases
        }),
        optionalTools: Object.freeze(input.optionalTools.map(tool => tool.name)),
        ...(input.repair == null ? {} : {
            repair: Object.freeze({
                validationCode: input.repair.validationCode,
                action: learningRepairAction(input.repair.validationCode)
            })
        })
    });
}

export function learningContractPromptInstruction(request) {
    const input = request.input;
    const inputAvailable = [input.accumulatedRouteKnowledge, ...(input.prerequisiteKnowledge ?? []).map(route => route.knowledge)]
        .some(group => group.some(topic => /\brecibir valores mediante leer\b/u.test(normalized(topic))));
    return [
        "Eres CIPHER. Crea una práctica ejecutable de CLRS en español, fiel a lessonObjective y expectedPractice.",
        "Exige únicamente técnicas de currentKnowledge o previousKnowledge; lo no incluido está fuera de alcance, aun si no figura en excludedExamples.",
        inputAvailable
            ? "Si se procesan datos variables, especifica su formato en stdin y la salida. Si es una función, haz observable su retorno en stdout."
            : "No pidas entrada ni repetir datos del usuario: todas las pruebas llevan stdin:\"\". Un mensaje literal no necesita variables ni cálculos.",
        "Sólo funcionalidad, sin teoría, arquitectura ni Big O. Son válidas las variantes equivalentes. optionalTools son ayudas; nunca son requisitos de ejercicios o pruebas.",
        "Usa escribir de CLRS; si aplican, = para asignar y == para comparar.",
        clrsNamingInstruction({ compact: true }),
        "Sólo un JSON con title, description, requirements y testCases; sin client, solución, puntajes ni pagos.",
        "Inicia cada requisito con un verbo (Implementa, Muestra, Calcula). Un requisito y una prueba bastan; respeta limits. requirementIds enlaza posiciones reales: [\"REQ-1\"] si sólo hay uno.",
        "Cada prueba: id TC-1 (único), kind (normal, boundary, invalid), requirementIds, explanation breve, stdin y expected literales, comparison (prefiere exact; incluye el salto final de escribir) y timeoutMs entero 100–10000.",
        request.input.repair == null ? "" : "Es el único reintento: regenera el contrato bajo el mismo alcance y corrige el motivo indicado en repair."
    ].filter(Boolean).join(" ");
}

function learningRepairAction(code) {
    if (code.includes("FUTURE_KNOWLEDGE") || code.includes("LESSON_MISMATCH")) {
        return "Redacta otra práctica más simple; limita cada requisito y prueba a expectedPractice.";
    }
    if (code.includes("REQUIREMENT_IDS") || code === "BROKER95_TEST_CASE_REQUIREMENT_UNKNOWN") {
        return "Usa un requisito y enlaza cada caso sólo con REQ-1.";
    }
    if (code.includes("NOT_PROGRAMMABLE")) {
        return "Comienza el requisito con Implementa y pide código con una salida verificable.";
    }
    return "regenerar";
}

function uniqueKnowledge(items) {
    const seen = new Set();
    return (items ?? []).filter(item => {
        if (typeof item !== "string" || !item.trim()) { return false; }
        const key = normalized(item);
        if (seen.has(key)) { return false; }
        seen.add(key);
        return true;
    });
}

function selectWithin(items, bytes, count) {
    const selected = [];
    for (const item of items) {
        if (selected.length === count) { break; }
        if (encodedLength([...selected, item]) <= bytes) { selected.push(item); }
    }
    return Object.freeze(selected);
}

function encodedLength(value) {
    return utf8.encode(JSON.stringify(value)).length;
}

function normalized(value) {
    return value.normalize("NFD").replace(/\p{Mark}/gu, "").toLowerCase().trim();
}

function vocabulary(value) {
    return [...new Set((normalized(value).match(/[a-z]{4,}/gu) ?? []).filter(word => !STOP_WORDS.has(word)))];
}

/**
 * Convención de nombres de CLRS que comparten todas las tareas de CIPHER.
 * Se arma con los nombres públicos actuales para que no queden desfasados.
 */
export function clrsNamingInstruction({ compact = false } = {}) {
    // La generación de prácticas tiene un presupuesto de contexto ajustado.
    if (compact) {
        return `Usa ${ENTRY_FUNCTION_NAME}() y la biblioteca en PascalCase (${S.LENGTH}, ${S.SUBSTRING}); nunca LONG ni PRINCIPAL.`;
    }

    const examples = [S.LENGTH, S.SUBSTRING, S.CHARACTER_AT, S.IS_NUMBER, S.TO_STRING, S.APPEND, S.SORT]
        .join(", ");

    return `La función de entrada de CLRS es exactamente ${ENTRY_FUNCTION_NAME}(). Las funciones de la biblioteca ` +
        `usan su nombre público en PascalCase con palabras completas, por ejemplo ${examples}; ` +
        `${S.PI}() y ${S.E}() conservan su nombre. Nunca uses nombres antiguos en mayúsculas como LONG, SUBCAD o PRINCIPAL.`;
}
