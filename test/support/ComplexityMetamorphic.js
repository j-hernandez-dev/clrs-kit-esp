import { isDeepStrictEqual } from "node:util";
import { FrontendError } from "../../src/errors/FrontendErrors.js";
import { SemanticError } from "../../src/errors/SemanticError.js";
import { analyzeCoverageCase } from "./ComplexityAnalysis.js";
import { measurementProfiles } from "./ComplexityReferenceEvaluation.js";
import { compareAsymptoticGrowth, tryParseAsymptoticNotation } from "./AsymptoticNotation.js";
import { compileMeasuredFunction } from "./EmpiricalComplexityOracle.js";
import { withLibraries } from "./LibraryPrograms.js";
import { generateTransformations, smallerPrograms } from "./ComplexityTransformations.js";

const scenarios = ["best", "worst"];

function unconditional(claim) {
    return ["exact", "lower-bound", "upper-bound"].includes(claim.outcome) &&
        !claim.conditions?.length && claim.notation !== "O(?)";
}

// Los rótulos O(...) del informe no identifican la dirección de la cota.
// Comparar las restricciones sobre un mismo extremo, nunca best con worst.
export function compareClaims(before, after, domain) {
    const a = unconditional(before);
    const b = unconditional(after);
    if (!a || !b) {
        return { status: a ? "loss" : b ? "gain" : "inconclusive" };
    }
    const left = tryParseAsymptoticNotation(before.notation);
    const right = tryParseAsymptoticNotation(after.notation);
    if (!left || !right) {
        return { status: "inconclusive" };
    }
    const { comparison, relation } = compareAsymptoticGrowth(left, right, domain);
    if (relation === "unverified") {
        return { status: "inconclusive", relation };
    }
    const lowerA = before.outcome !== "upper-bound";
    const upperA = before.outcome !== "lower-bound";
    const lowerB = after.outcome !== "upper-bound";
    const upperB = after.outcome !== "lower-bound";
    if ((lowerA && upperB && (comparison === 1 || relation === "incomparable")) ||
        (lowerB && upperA && (comparison === -1 || relation === "incomparable"))) {
        return { status: "conflict", relation };
    }
    if (before.outcome === "exact" && after.outcome !== "exact") {
        return { status: "loss", relation };
    }
    if (after.outcome === "exact" && before.outcome !== "exact") {
        return { status: "gain", relation };
    }
    if (before.outcome !== after.outcome || relation === "incomparable") {
        return { status: "changed", relation };
    }
    if (comparison !== 0) {
        const lost = upperA ? comparison < 0 : comparison > 0;
        return { status: lost ? "loss" : "gain", relation };
    }
    if (before.confidence !== after.confidence || before.boundKind !== after.boundKind) {
        return { status: "changed", relation };
    }
    return { status: "stable", relation };
}

function checkReference(expected, claim, domain) {
    const { status } = compareClaims({ outcome: "exact", notation: expected }, claim, domain);
    if (!unconditional(claim) || status === "inconclusive") {
        return "inconclusive";
    }
    return status === "conflict" ? "refuted" : "compatible";
}

function analysis(entry, source) {
    const { summary, termination } = analyzeCoverageCase({ ...entry, source, scenario: "both" });
    const target = summary.functions.find(item => item.name === entry.functionName);
    if (!target) {
        throw new Error("El analizador no devolvió la función " + entry.functionName);
    }
    return { termination, ...target.scenarios };
}

function compareAnalysis(entry, a, b) {
    const changes = {};
    for (const scenario of scenarios) {
        const before = a[scenario];
        const after = b[scenario];
        changes[scenario] = {
            before, after, ...compareClaims(before, after, entry.domain)
        };
        const expected = entry.expected?.[scenario];
        if (expected) {
            const reference = {
                expected,
                before: checkReference(expected, before, entry.domain),
                after: checkReference(expected, after, entry.domain)
            };
            changes[scenario].reference = reference;
            if (changes[scenario].status !== "conflict" &&
                [reference.before, reference.after].includes("refuted")) {
                changes[scenario].status = "refuted";
            }
        }
    }
    const termination = a.termination === b.termination ? "stable"
        : [a.termination, b.termination].includes("non-terminating") &&
            [a.termination, b.termination].includes("terminates") ? "conflict"
            : a.termination === "terminates" ? "loss"
                : b.termination === "terminates" ? "gain" : "changed";
    changes.termination = { before: a.termination, after: b.termination, status: termination };
    return changes;
}

async function observe(fn, input, budget) {
    const args = structuredClone(input);
    const output = [];
    const result = await fn.invoke(args, {
        budget, onWrite: (...values) => output.push(structuredClone(values))
    });
    if (result.status !== "returned") {
        return { status: result.status, message: result.error?.message ?? result.limit };
    }
    // Copiar un arreglo y devolver el parámetro original no son equivalentes,
    // aunque su contenido sea idéntico.
    const { value } = result;
    const alias = Array.isArray(value) ? args.indexOf(value) : -1;
    return { status: result.status, value, alias, args, output };
}

function examples(entry, sizes) {
    return Object.keys(entry.inputs).flatMap(family =>
        measurementProfiles(entry, family, sizes[0]).flatMap(({ name, input }) =>
            sizes.map(size => ({ family: family + "/" + name, size, input: input(size) }))));
}

async function evaluate(entry, source, samples, budget) {
    const fn = await compileMeasuredFunction(source, entry.functionName, { maxDepth: 128 });
    const runs = [];
    for (const { input } of samples) {
        runs.push(await observe(fn, input, budget));
        if (runs.at(-1).status !== "returned") {
            return { runs, analysis: null };
        }
    }
    return { runs, analysis: analysis(entry, source) };
}

function comparePair(entry, samples, before, after) {
    for (const [index, { family, size }] of samples.entries()) {
        const a = before.runs[index];
        const b = after.runs[index];
        if (a.status !== "returned" || b.status !== "returned") {
            return {
                status: "incomplete", family, size,
                before: a.message ?? a.status, after: b.message ?? b.status
            };
        }
        for (const field of ["value", "args", "alias", "output"]) {
            if (!isDeepStrictEqual(a[field], b[field])) {
                return { status: "different-behavior", family, size, field };
            }
        }
    }
    const changes = compareAnalysis(entry, before.analysis, after.analysis);
    const statuses = Object.values(changes).map(item => item.status);
    const status = ["conflict", "refuted", "loss", "changed", "inconclusive", "gain", "stable"]
        .find(item => statuses.includes(item));
    return { status, changes, executions: samples.length };
}

export async function checkPair(entry, variant, { sizes = [4, 8, 16, 32], budget } = {}) {
    const samples = examples(entry, sizes);
    if (!samples.length) {
        throw new RangeError("El par necesita entradas de control.");
    }
    const before = await evaluate(entry, entry.source, samples, budget);
    const after = await evaluate(entry, variant, samples, budget);
    return comparePair(entry, samples, before, after);
}

// La firma exige el mismo síntoma, dirección de cota y órdenes en ambos
// escenarios. No basta con que el ejemplo reducido «también falle».
function signature(result) {
    if (!result.changes) {
        return null;
    }
    return JSON.stringify([
        result.changes.termination,
        ...scenarios.map(scenario => {
            const { status, before, after } = result.changes[scenario];
            return [status, before.outcome, before.notation, after.outcome, after.notation];
        })
    ]);
}

function rewrite(entry, rule) {
    if (entry.rewrite) {
        return entry.rewrite(entry.source);
    }
    return generateTransformations(entry, [rule])[0]?.source;
}

async function reduce(entry, pair, original, samples, { budget, maxAttempts }) {
    const wanted = signature(pair);
    const seen = new Set();
    let source = entry.source;
    let variant = pair.variant;
    let exhausted = false;
    search: for (;;) {
        for (const candidate of smallerPrograms(source, entry.functionName)) {
            if (seen.has(candidate)) {
                continue;
            }
            if (seen.size >= maxAttempts) {
                exhausted = true;
                break search;
            }
            seen.add(candidate);
            try {
                const next = rewrite({ ...entry, source: candidate }, pair.rule);
                if (!next || next === candidate || candidate.length + next.length >= source.length + variant.length) {
                    continue;
                }
                const before = await evaluate(entry, candidate, samples, budget);
                if (!isDeepStrictEqual(before.runs, original.runs)) {
                    continue;
                }
                const after = await evaluate(entry, next, samples, budget);
                if (signature(comparePair(entry, samples, before, after)) !== wanted) {
                    continue;
                }
                source = candidate;
                variant = next;
                continue search;
            } catch (error) {
                // Una eliminación puede romper el alcance o dejar un uso sin
                // declaración. Los errores internos del motor deben propagarse.
                if (!(error instanceof FrontendError || error instanceof SemanticError)) {
                    throw error;
                }
            }
        }
        break;
    }
    return {
        source, variant, attempts: seen.size, exhausted,
        removedLines: entry.source.split("\n").length - source.split("\n").length
    };
}

export async function checkTransformations(original, {
    rule, sizes = [4, 8, 16, 32], budget = 50000, maxAttempts = 32
} = {}) {
    // Con su cabecera desde el principio, las líneas de cada reducción se
    // cuentan sobre el mismo programa.
    const entry = { ...original, source: withLibraries(original.source) };
    if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 0) {
        throw new RangeError("El límite de intentos de reducción no es válido.");
    }
    const variants = entry.rewrite
        ? [{ rule: entry.rule, source: entry.rewrite(entry.source) }]
        : generateTransformations(entry);
    const selected = variants.filter(item => rule == null || rule === item.rule);
    if (!selected.length) {
        return [];
    }

    const samples = examples(entry, sizes);
    if (!samples.length) {
        throw new RangeError("El par necesita entradas de control.");
    }
    const baseline = await evaluate(entry, entry.source, samples, budget);
    const pairs = [];
    for (const { rule: name, source: variant } of selected) {
        if (!variant || variant === entry.source) {
            throw new Error("No se pudo materializar la transformación " + name + " de " + entry.id);
        }
        const after = await evaluate(entry, variant, samples, budget);
        const comparison = comparePair(entry, samples, baseline, after);
        const pair = { id: entry.id, group: entry.group, rule: name, ...comparison };
        if (comparison.status !== "stable") {
            pair.source = entry.source;
            pair.variant = variant;
        }
        if (["conflict", "refuted", "loss", "changed"].includes(comparison.status) && maxAttempts > 0) {
            pair.reduction = await reduce(entry, pair, baseline, samples, { budget, maxAttempts });
        }
        pairs.push(pair);
    }
    return pairs;
}
