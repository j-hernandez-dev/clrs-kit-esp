import { CostAnalysisVisitor } from "../../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "../../src/complex/coverage/index.js";
import { parseSource } from "../../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../../src/semantic/SemanticAnalyzer.js";
import { tryParseAsymptoticNotation } from "./AsymptoticNotation.js";
import {
    checkGrowth,
    compileMeasuredFunction,
    measureSteps
} from "./EmpiricalComplexityOracle.js";

/**
 * Pruebas diferenciales con programas aleatorios.
 *
 * Un generador con semilla escribe funciones pequeñas `F(A[], x)` con ciclos
 * anidados (`para` ascendentes y descendentes con límites que dependen del
 * ciclo externo, mitades, duplicaciones, búsquedas con dos índices),
 * condiciones sobre los datos, salidas tempranas e intercambios. Para cada
 * programa se compara lo que afirma el analizador con la ejecución real en
 * varias familias de entradas.
 *
 * Sólo se contrastan las direcciones que valen para cualquier entrada:
 *
 * - el peor caso acota por arriba: si se afirma O(f) o Θ(f), ninguna entrada
 *   puede crecer claramente más rápido que f;
 * - el mejor caso acota por abajo: si se afirma Θ(g) u Ω(g), ninguna entrada
 *   puede crecer claramente más lento que g;
 * - si se afirma un orden, la ejecución termina.
 *
 * La otra mitad de un Θ (que alguna entrada alcance el orden) depende de
 * encontrar esa entrada y no se comprueba aquí.
 */
export function generateRandomProgram(seed) {
    // Semillas consecutivas dan programas distintos desde el primer valor.
    const random = pseudoRandom(Math.imul(seed, 2654435761) ^ 0x9e3779b9);
    const pick = items => items[Math.floor(random() * items.length)];
    const names = ["i", "j", "k", "h"];
    const lines = ["F(A[], x)", "    c = 0"];
    let loops = 0;

    const block = (depth, scope, indent) => {
        const count = 1 + Math.floor(random() * 2);

        for (let index = 0; index < count; index += 1) {
            statement(depth, scope, indent);
        }
    };
    const pad = indent => "    ".repeat(indent);
    const indexIn = scope => {
        const indexes = scope.filter(item => item.index);

        return indexes.length === 0 ? "0" : pick(indexes).name;
    };

    const statement = (depth, scope, indent) => {
        const options = ["count", "count", "if"];

        if (depth < 3 && loops < 4) {
            options.push("loop", "loop", "loop");
        }

        if (scope.some(item => item.index)) {
            options.push("swap", "return");
        }

        const kind = pick(options);

        if (kind === "count") {
            lines.push(`${pad(indent)}c = c + 1`);
        } else if (kind === "if") {
            lines.push(`${pad(indent)}si A[${indexIn(scope)}] > x`);
            lines.push(`${pad(indent + 1)}c = c + 1`);
        } else if (kind === "swap") {
            const first = indexIn(scope);

            lines.push(`${pad(indent)}si A[${first}] > A[0]`);
            lines.push(`${pad(indent + 1)}t = A[${first}]`);
            lines.push(`${pad(indent + 1)}A[${first}] = A[0]`);
            lines.push(`${pad(indent + 1)}A[0] = t`);
        } else if (kind === "return") {
            lines.push(`${pad(indent)}si A[${indexIn(scope)}] == x`);
            lines.push(`${pad(indent + 1)}retornar c`);
        } else {
            loop(depth, scope, indent);
        }
    };

    const loop = (depth, scope, indent) => {
        const variable = names[loops % names.length];
        const outer = scope.filter(item => item.index);
        const outerName = outer.length === 0 ? null : outer.at(-1).name;
        const kinds = ["up", "up", "down", "halving", "doubling", "search"];
        const kind = pick(kinds);

        loops += 1;

        if (kind === "up" || kind === "down") {
            const low = pick(["0", "1", ...(outerName == null ? [] : [outerName, `${outerName} + 1`])]);
            const high = pick([
                "LONG(A) - 1",
                "PISO(LONG(A) / 2)",
                ...(outerName == null ? [] : [outerName, `${outerName} - 1`])
            ]);

            lines.push(kind === "up"
                ? `${pad(indent)}para ${variable} = ${low} hasta ${high}`
                : `${pad(indent)}para ${variable} = ${high} bajando ${low}`);
            block(depth + 1, [...scope, { name: variable, index: true }], indent + 1);
            return;
        }

        if (kind === "halving") {
            lines.push(`${pad(indent)}${variable} = LONG(A)`);
            lines.push(`${pad(indent)}mientras ${variable} > 1`);
            block(depth + 1, scope, indent + 1);
            lines.push(`${pad(indent + 1)}${variable} = PISO(${variable} / 2)`);
            return;
        }

        if (kind === "doubling") {
            lines.push(`${pad(indent)}${variable} = 1`);
            lines.push(`${pad(indent)}mientras ${variable} < LONG(A)`);
            block(depth + 1, [...scope, { name: variable, index: true }], indent + 1);
            lines.push(`${pad(indent + 1)}${variable} = ${variable} * 2`);
            return;
        }

        lines.push(`${pad(indent)}${variable} = 0`);
        lines.push(`${pad(indent)}mientras ${variable} < LONG(A) y A[${variable}] != x`);
        block(depth + 1, [...scope, { name: variable, index: true }], indent + 1);
        lines.push(`${pad(indent + 1)}${variable} = ${variable} + 1`);
    };

    // Siempre hay al menos un ciclo: sin él, muchas semillas darían el
    // mismo programa constante.
    loop(1, [], 1);
    block(1, [], 1);
    lines.push("    retornar c");

    return Object.freeze({ seed, source: lines.join("\n"), functionName: "F" });
}

/**
 * Familias de entradas: arreglos ordenados, invertidos, constantes y
 * permutados, con valores buscados dentro y fuera del arreglo.
 */
export const DIFFERENTIAL_INPUTS = Object.freeze([
    Object.freeze({ name: "ascendente, x = 0", input: size => [range(size), 0] }),
    Object.freeze({ name: "ascendente, x ausente", input: size => [range(size), -1] }),
    Object.freeze({ name: "descendente, x al medio", input: size => [range(size).reverse(), Math.floor(size / 2)] }),
    Object.freeze({ name: "constante, x igual", input: size => [Array.from({ length: size }, () => 3), 3] }),
    Object.freeze({ name: "permutación, x mayor", input: size => [shuffled(size, size), size] })
]);

// Tamaños crecientes; se contrastan los tres mayores que terminan dentro del
// presupuesto, donde los términos de orden menor ya pesan poco.
const SIZES = Object.freeze([16, 32, 64, 128, 256, 512, 1024]);
const COMPARED_SIZES = 3;

export async function checkRandomProgram(program) {
    const claims = analyzeClaims(program);
    const compiled = await compileMeasuredFunction(program.source, program.functionName);
    const findings = [];
    let checked = 0;

    for (const family of DIFFERENTIAL_INPUTS) {
        const measurements = await measureSteps(compiled, {
            sizes: SIZES,
            input: family.input
        });

        for (const claim of claims) {
            const notation = tryParseAsymptoticNotation(claim.notation);

            if (notation == null) {
                continue;
            }

            // Un orden afirmado exige que la ejecución termine. Agotar el
            // presupuesto con el tamaño menor no es trabajo polinómico.
            if (measurements[0].status === "exhausted") {
                findings.push({ claim, family: family.name, reason: "no terminó con el tamaño menor" });
                continue;
            }

            const completed = measurements.slice(
                0,
                measurements.findIndex(item => item.status !== "returned") >>> 0
            );

            if (completed.length < COMPARED_SIZES) {
                continue;
            }

            const result = checkGrowth({
                measurements: completed.slice(-COMPARED_SIZES),
                notation,
                variables: size => ({ n: size }),
                direction: claim.direction
            });

            if (result.verdict === "contradiction") {
                findings.push({ claim, family: family.name, reason: result.reason });
            } else if (result.verdict === "consistent") {
                checked += 1;
            }
        }
    }

    return Object.freeze({ program, claims, findings, checked });
}

/**
 * Afirmaciones contrastables: el techo del peor caso y el piso del mejor.
 * Las conclusiones condicionadas o con símbolos distintos de n se omiten.
 */
function analyzeClaims(program) {
    const { ast } = parseSource(program.source);

    new SemanticAnalyzer().analyze(ast);

    const report = new CostAnalysisVisitor().costAnalysis(ast);
    const claims = [];

    for (const scenario of ["best", "worst"]) {
        const summary = summarizeComplexityCoverage({
            report,
            functionName: program.functionName,
            scenario
        });
        const details = summary.functions.find(item =>
            item.name === program.functionName
        )?.scenarios[scenario];
        const notation = details?.notation;

        if (typeof notation !== "string" || notation === "O(?)" || /[a-mo-z]/u.test(notation.replace(/log/gu, ""))) {
            continue;
        }

        const body = notation.replace(/^O\((.*)\)$/u, "$1");

        if (scenario === "worst" && ["exact", "upper-bound"].includes(details.outcome)) {
            claims.push({ scenario, outcome: details.outcome, notation: body, direction: "upper" });
        }

        if (scenario === "best" && ["exact", "lower-bound"].includes(details.outcome)) {
            claims.push({ scenario, outcome: details.outcome, notation: body, direction: "lower" });
        }
    }

    return claims;
}

function range(size) {
    return Array.from({ length: size }, (_, index) => index);
}

function shuffled(size, seed) {
    const values = range(size);
    const random = pseudoRandom(seed);

    for (let index = size - 1; index > 0; index -= 1) {
        const other = Math.floor(random() * (index + 1));

        [values[index], values[other]] = [values[other], values[index]];
    }

    return values;
}

function pseudoRandom(seed) {
    let state = (seed >>> 0) || 1;

    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;

        return state / 2 ** 32;
    };
}
