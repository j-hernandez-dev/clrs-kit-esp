import { CostAnalysisVisitor } from "../../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "../../src/complex/coverage/index.js";
import { parseSource } from "../../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../../src/semantic/SemanticAnalyzer.js";
import { evaluateLogGrowth, tryParseAsymptoticNotation } from "./AsymptoticNotation.js";
import {
    checkGrowth,
    compileMeasuredFunction,
    DEFAULT_GROWTH_TOLERANCE,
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
 * Recursiones con un índice: hacia el final del arreglo (`R(A, i + 1, x)`),
 * hacia el principio (`R(A, i - 1, x)`) o duplicándose con una guarda
 * (`R(A, 2i + 1, x)` o `2i + 2` si `2i + 2 < LONG(A)`), con salidas
 * tempranas por los datos, un recorrido lineal opcional desde el índice y
 * una función `F(A[], x)` que hace la primera llamada.
 */
export function generateRandomRecursiveProgram(seed) {
    const random = pseudoRandom(Math.imul(seed, 2246822519) ^ 0x85ebca6b);
    const pick = items => items[Math.floor(random() * items.length)];
    const kind = pick(["forward", "forward", "backward", "doubling"]);
    const lines = ["R(A[], i, x)"];

    if (kind === "forward") {
        lines.push("    si i >= LONG(A)", "        retornar 0");
    } else if (kind === "backward") {
        lines.push("    si i < 0", "        retornar 0");
    } else {
        lines.push("    si i >= LONG(A)", "        retornar 0");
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
                    ? "    para j = i hasta LONG(A) - 1"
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
            "    si 2 * i + 2 < LONG(A) y A[2 * i + 2] > A[m]",
            "        m = 2 * i + 2",
            "    si m < LONG(A)",
            "        retornar c + R(A, m, x)",
            "    retornar c"
        );
    }

    lines.push(
        "F(A[], x)",
        kind === "backward"
            ? "    retornar R(A, LONG(A) - 1, x)"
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

            const window = completed.slice(-COMPARED_SIZES);
            const result = checkGrowth({
                measurements: window,
                notation,
                variables: size => ({ n: size }),
                direction: claim.direction
            });

            if (
                result.verdict === "contradiction" &&
                !(claim.direction === "lower" && incrementsKeepUp(window, notation))
            ) {
                findings.push({ claim, family: family.name, reason: result.reason });
            } else if (result.verdict === "consistent") {
                checked += 1;
            }
        }
    }

    return Object.freeze({ program, claims, findings, checked });
}

/**
 * Un piso Ω(f) con un término más lento de constante grande (`n/2 + 10 log² n`)
 * crece menos que f a estos tamaños aunque sea Θ(f): el término lento todavía
 * pesa más. Sus incrementos, en cambio, siguen a los de f: Δpasos/Δf tiende a
 * la constante de f. Si el orden real fuera menor, Δpasos/Δf caería hacia 0.
 * La contradicción se descarta si ese cociente no cae más que la tolerancia
 * entre las dos ventanas consecutivas.
 */
function incrementsKeepUp(window, notation) {
    if (window.length < 3) {
        return false;
    }

    const value = size => Math.exp(evaluateLogGrowth(notation, { n: size }));
    const [first, second, third] = window.slice(-3);
    const early = (second.steps - first.steps) / (value(second.size) - value(first.size));
    const late = (third.steps - second.steps) / (value(third.size) - value(second.size));

    return (
        Number.isFinite(early) &&
        Number.isFinite(late) &&
        early > 0 &&
        late > 0 &&
        late / early >= 1 / DEFAULT_GROWTH_TOLERANCE
    );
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
