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
import { withLibraries } from "./LibraryPrograms.js";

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
export function generateRandomProgram(seed, { steps = false } = {}) {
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
        const options = ["count", "count", "if", "select"];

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
        } else if (kind === "select") {
            // Una variable que las ramas eligen y una condición posterior
            // consulta (`m = i; si …: m = l; si m != i …`): los hechos
            // después del `si` deben venir de todas las ramas.
            const chosen = 1 + Math.floor(random() * 2);

            lines.push(`${pad(indent)}m = 0`);
            lines.push(`${pad(indent)}si A[${indexIn(scope)}] > x`);
            lines.push(`${pad(indent + 1)}m = 1`);

            if (random() < 0.5) {
                lines.push(`${pad(indent)}sino`);
                lines.push(`${pad(indent + 1)}m = 2`);
            }

            lines.push(`${pad(indent)}si m == ${chosen}`);

            if (depth < 3 && loops < 4) {
                loop(depth, scope, indent + 1);
            } else {
                lines.push(`${pad(indent + 1)}c = c + 1`);
            }
        } else {
            loop(depth, scope, indent);
        }
    };

    const loop = (depth, scope, indent) => {
        const variable = names[loops % names.length];
        const outer = scope.filter(item => item.index);
        const outerName = outer.length === 0 ? null : outer.at(-1).name;
        const kinds = ["up", "up", "down", "halving", "doubling", "search"];

        // Con `steps`, también ciclos para con paso explícito (CLRS `by`).
        if (steps) {
            kinds.push("up-step", "up-step", "down-step");
        }

        const kind = pick(kinds);

        loops += 1;

        if (kind === "up" || kind === "down") {
            const low = pick(["0", "1", ...(outerName == null ? [] : [outerName, `${outerName} + 1`])]);
            const high = pick([
                "Longitud(A) - 1",
                "Piso(Longitud(A) / 2)",
                ...(outerName == null ? [] : [outerName, `${outerName} - 1`])
            ]);

            lines.push(kind === "up"
                ? `${pad(indent)}para ${variable} = ${low} hasta ${high}`
                : `${pad(indent)}para ${variable} = ${high} bajahasta ${low}`);
            block(depth + 1, [...scope, { name: variable, index: true }], indent + 1);
            return;
        }

        if (kind === "up-step" || kind === "down-step") {
            const low = pick(["0", "1", ...(outerName == null ? [] : [outerName])]);
            const high = pick([
                "Longitud(A) - 1",
                ...(outerName == null ? [] : [outerName, `Longitud(A) - 1 - ${outerName}`])
            ]);
            const step = pick([
                "2",
                "3",
                "Piso(Longitud(A) / 4) + 1",
                ...(outerName == null ? [] : [`${outerName} + 1`])
            ]);

            lines.push(kind === "up-step"
                ? `${pad(indent)}para ${variable} = ${low} hasta ${high} paso ${step}`
                : `${pad(indent)}para ${variable} = ${high} bajahasta ${low} paso ${step}`);
            block(depth + 1, [...scope, { name: variable, index: true }], indent + 1);
            return;
        }

        if (kind === "halving") {
            lines.push(`${pad(indent)}${variable} = Longitud(A)`);
            lines.push(`${pad(indent)}mientras ${variable} > 1`);
            block(depth + 1, scope, indent + 1);
            lines.push(`${pad(indent + 1)}${variable} = Piso(${variable} / 2)`);
            return;
        }

        if (kind === "doubling") {
            lines.push(`${pad(indent)}${variable} = 1`);
            lines.push(`${pad(indent)}mientras ${variable} < Longitud(A)`);
            block(depth + 1, [...scope, { name: variable, index: true }], indent + 1);
            lines.push(`${pad(indent + 1)}${variable} = ${variable} * 2`);
            return;
        }

        lines.push(`${pad(indent)}${variable} = 0`);
        lines.push(`${pad(indent)}mientras ${variable} < Longitud(A) y A[${variable}] != x`);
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
 * Recursiones con un índice: hacia el final del arreglo (`R(A, i + 1, x)`),
 * hacia el principio (`R(A, i - 1, x)`) o duplicándose con una guarda
 * (`R(A, 2i + 1, x)` o `2i + 2` si `2i + 2 < Longitud(A)`), con salidas
 * tempranas por los datos, un recorrido lineal opcional desde el índice y
 * una función `F(A[], x)` que hace la primera llamada.
 */
export function generateRandomRecursiveProgram(seed) {
    const random = pseudoRandom(Math.imul(seed, 2246822519) ^ 0x85ebca6b);
    const pick = items => items[Math.floor(random() * items.length)];
    const kind = pick(["forward", "forward", "backward", "doubling"]);
    const lines = ["R(A[], i, x)"];

    if (kind === "forward") {
        lines.push("    si i >= Longitud(A)", "        retornar 0");
    } else if (kind === "backward") {
        lines.push("    si i < 0", "        retornar 0");
    } else {
        lines.push("    si i >= Longitud(A)", "        retornar 0");
    }

    lines.push("    c = 0");

    const statements = 1 + Math.floor(random() * 3);

    for (let index = 0; index < statements; index += 1) {
        const statement = pick(["count", "if", "exit", "scan"]);

        if (statement === "count") {
            lines.push("    c = c + 1");
        } else if (statement === "if") {
            lines.push("    si A[i] > x", "        c = c + 1");
        } else if (statement === "exit") {
            lines.push("    si A[i] == x", "        retornar c");
        } else if (kind !== "doubling") {
            lines.push(
                kind === "forward"
                    ? "    para j = i hasta Longitud(A) - 1"
                    : "    para j = 0 hasta i",
                "        c = c + 1"
            );
        }
    }

    if (kind === "forward") {
        lines.push(`    retornar c + R(A, i + ${pick(["1", "1", "2"])}, x)`);
    } else if (kind === "backward") {
        lines.push("    retornar c + R(A, i - 1, x)");
    } else {
        lines.push(
            "    m = 2 * i + 1",
            "    si 2 * i + 2 < Longitud(A) y A[2 * i + 2] > A[m]",
            "        m = 2 * i + 2",
            "    si m < Longitud(A)",
            "        retornar c + R(A, m, x)",
            "    retornar c"
        );
    }

    lines.push(
        "F(A[], x)",
        kind === "backward"
            ? "    retornar R(A, Longitud(A) - 1, x)"
            : "    retornar R(A, 0, x)"
    );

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

// Contrastar la serie completa. Una serie truncada no es un acierto ni
// un contraejemplo, aunque haya suficientes puntos en el prefijo.
const SIZES = Object.freeze([16, 32, 64, 128, 256, 512, 1024]);

export async function checkRandomProgram(program, { budget, sizes = SIZES } = {}) {
    const claims = analyzeClaims(program);
    const compiled = await compileMeasuredFunction(program.source, program.functionName);
    const findings = [];
    const inconclusive = [];
    const errors = [];
    let checked = 0;
    const runs = { returned: 0, exhausted: 0, error: 0 };

    for (const family of DIFFERENTIAL_INPUTS) {
        const measurements = await measureSteps(compiled, { sizes, input: family.input, budget });
        for (const item of measurements) runs[item.status] += 1;
        const failed = measurements.find(item => item.status === "error");
        if (failed) {
            errors.push({ family: family.name, size: failed.size, reason: failed.error.message });
        }

        for (const claim of claims) {
            const notation = tryParseAsymptoticNotation(claim.notation);
            const result = notation == null
                ? { verdict: "unverifiable", code: "unknown-notation", reason: "Notación no evaluable." }
                : checkGrowth({
                    measurements, notation,
                    variables: size => ({ n: size }),
                    direction: claim.direction
                });

            if (result.verdict === "consistent") {
                checked += 1;
                continue;
            }

            const target = result.verdict === "contradiction" ? findings : inconclusive;
            target.push({ claim, family: family.name, code: result.code, reason: result.reason });
        }
    }

    return Object.freeze({ program, claims, findings, inconclusive, errors, checked, runs });
}

/**
 * Afirmaciones contrastables: el techo del peor caso y el piso del mejor.
 * Las conclusiones condicionadas o con símbolos distintos de n se omiten.
 */
function analyzeClaims(program) {
    const { ast } = parseSource(withLibraries(program.source));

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

        if (details?.conditions?.length || typeof notation !== "string" || notation === "O(?)" ||
            /[a-mo-z]/u.test(notation.replace(/log/gu, ""))) {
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
