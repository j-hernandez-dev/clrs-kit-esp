/**
 * Oráculo empírico para el banco de referencia del analizador de complejidad.
 *
 * Compila una función CLRS con el generador JavaScript real del producto y la
 * ejecuta en este mismo proceso. Cada marcador de ubicación que el generador
 * emite antes de una instrucción, de una condición o del incremento de un
 * ciclo cuenta como un paso: es la misma unidad que el modelo de costo asigna
 * a cada línea (`c`). La ejecución se detiene al agotar un presupuesto de
 * pasos, lo que permite contrastar también las afirmaciones de no
 * terminación.
 *
 * Vive en `test/` a propósito: el núcleo de complejidad no puede depender del
 * compilador ni del runtime (`scripts/architecture/module-policy.mjs`).
 */
import { NodeTypes } from "../../src/ast/core/NodeTypes.js";
import { DEFAULT_GENERATION_CONTEXT } from "../../src/compiler/GenerationContext.js";
import { JavaScriptGenerator } from "../../src/compiler/JavaScriptGenerator.js";
import { JavaScriptIdentifierResolver } from "../../src/compiler/JavaScriptIdentifierResolver.js";
import { buildProgramRuntime } from "../../src/compiler/runtime/ProgramRuntimeSource.js";
import { parseSource } from "../../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../../src/semantic/SemanticAnalyzer.js";
import { evaluateLogGrowth } from "./AsymptoticNotation.js";

export const DEFAULT_STEP_BUDGET = 3_000_000;

/** Tolerancia multiplicativa entre el crecimiento medido y el afirmado. */
export const DEFAULT_GROWTH_TOLERANCE = 1.6;

const STEP_HOOK = "__clrsOracleStep";
const AsyncFunction = (async () => {}).constructor;

export class StepBudgetExceeded extends Error {
    constructor(budget) {
        super(`Se agotó el presupuesto de ${budget} pasos.`);
        this.name = "StepBudgetExceeded";
        this.budget = budget;
    }
}

/**
 * Compila `functionName` de un programa CLRS y devuelve un invocador que
 * cuenta pasos.
 *
 * @param {string | string[]} source
 * @param {string} functionName
 */
export async function compileMeasuredFunction(source, functionName) {
    const text = Array.isArray(source) ? source.join("\n") : String(source);
    const { ast } = parseSource(text);
    const semanticModel = new SemanticAnalyzer().analyze(ast);
    const declaration = ast.statements.find(statement =>
        statement.type === NodeTypes.FUNCTION_DECLARATION &&
        statement.identifier?.name === functionName
    );

    if (declaration == null) {
        throw new Error(`No existe la función ${functionName}.`);
    }

    const generator = new JavaScriptGenerator();
    const generationContext = DEFAULT_GENERATION_CONTEXT;
    const userCode = generator.emitProgram(ast, {
        semanticModel,
        generationContext
    });
    const emittedName = new JavaScriptIdentifierResolver(semanticModel)
        .resolve(declaration.identifier);
    const marker = `setRuntimeLocation_${generationContext.programKey}(`;

    if (!userCode.includes(marker)) {
        throw new Error("El generador no emitió marcadores de ubicación.");
    }

    const { library } = buildProgramRuntime(generationContext);
    // `library` termina abriendo el bloque `try` del programa; el código del
    // usuario se ejecuta dentro de él, igual que en el artefacto publicado.
    const body =
        library +
        "\n" +
        userCode.split(marker).join(`${STEP_HOOK}(`) +
        `\n__clrsOracle.target = ${emittedName};\n` +
        "} catch (error) {\n    throw error;\n}\n";
    const counter = {
        steps: 0,
        budget: DEFAULT_STEP_BUDGET
    };
    const sandbox = createSandbox();
    const exports = {};
    const factory = new AsyncFunction(
        ...Object.keys(sandbox),
        "__clrsOracle",
        STEP_HOOK,
        body
    );

    await factory(
        ...Object.values(sandbox),
        exports,
        () => {
            counter.steps += 1;

            if (counter.steps > counter.budget) {
                throw new StepBudgetExceeded(counter.budget);
            }
        }
    );

    if (typeof exports.target !== "function") {
        throw new Error(`No se pudo enlazar la función ${functionName}.`);
    }

    return Object.freeze({
        functionName,
        /**
         * @param {unknown[]} args
         * @param {{ budget?: number }} [options]
         */
        async invoke(args, { budget = DEFAULT_STEP_BUDGET } = {}) {
            counter.steps = 0;
            counter.budget = budget;

            try {
                const value = await exports.target(...args);

                return { status: "returned", steps: counter.steps, value };
            } catch (error) {
                if (error instanceof StepBudgetExceeded) {
                    return { status: "exhausted", steps: counter.steps };
                }

                return { status: "error", steps: counter.steps, error };
            }
        }
    });
}

/**
 * Ejecuta la función para cada tamaño con entradas recién generadas.
 *
 * @param {{ invoke: Function }} compiled
 * @param {{ sizes: number[], input: (size: number) => unknown[], budget?: number }} options
 */
export async function measureSteps(compiled, { sizes, input, budget }) {
    const measurements = [];

    for (const size of sizes) {
        const result = await compiled.invoke(input(size), { budget });

        measurements.push(Object.freeze({
            size,
            steps: result.steps,
            status: result.status,
            error: result.error ?? null
        }));
    }

    return Object.freeze(measurements);
}

/**
 * Contrasta el crecimiento medido con una notación entre el menor y el mayor
 * tamaño medido. Las constantes multiplicativas se cancelan.
 *
 * - `upper`: la notación es una cota superior (O). Se contradice si los pasos
 *   crecen claramente más rápido que la notación.
 * - `lower`: la notación es una cota inferior (Ω). Se contradice si los pasos
 *   crecen claramente más lento.
 * - `tight`: ambas comprobaciones (Θ).
 *
 * @returns {{ verdict: "consistent" | "contradiction" | "unverifiable", ratio: number, reason: string | null }}
 */
export function checkGrowth({
    measurements,
    notation,
    variables,
    direction,
    tolerance = DEFAULT_GROWTH_TOLERANCE
}) {
    const failed = measurements.find(item => item.status !== "returned");

    if (failed != null) {
        return {
            verdict: "unverifiable",
            ratio: Number.NaN,
            reason: `La ejecución con tamaño ${failed.size} terminó con estado ${failed.status}.`
        };
    }

    const first = measurements[0];
    const last = measurements.at(-1);
    const growth =
        Math.log(Math.max(last.steps, 1)) -
        Math.log(Math.max(first.steps, 1));
    const claimed =
        evaluateLogGrowth(notation, variables(last.size)) -
        evaluateLogGrowth(notation, variables(first.size));

    if (!Number.isFinite(claimed)) {
        return {
            verdict: "unverifiable",
            ratio: Number.NaN,
            reason: `No se pudo evaluar ${notation.source} con las variables del caso.`
        };
    }

    const ratio = Math.exp(growth - claimed);
    const tooFast =
        direction !== "lower" && ratio > tolerance;
    const tooSlow =
        direction !== "upper" && ratio < 1 / tolerance;

    return {
        verdict: tooFast || tooSlow ? "contradiction" : "consistent",
        ratio,
        reason: tooFast
            ? `Los pasos crecen ${ratio.toFixed(2)} veces más que ${notation.source}.`
            : tooSlow
                ? `Los pasos crecen ${(1 / ratio).toFixed(2)} veces menos que ${notation.source}.`
                : null
    };
}

/**
 * Entorno mínimo del runtime. Los programas del catálogo no usan archivos ni
 * entrada interactiva; cualquier intento se reporta como error.
 */
function createSandbox() {
    const unavailable = name => () => {
        throw new Error(`${name} no está disponible en el oráculo empírico.`);
    };
    const silent = () => {};

    return {
        process: Object.freeze({
            env: Object.freeze({}),
            exit: unavailable("process.exit"),
            stdout: Object.freeze({ write: silent }),
            stderr: Object.freeze({ write: silent })
        }),
        console: Object.freeze({
            log: silent,
            info: silent,
            warn: silent,
            error: silent
        }),
        createInterface: unavailable("createInterface"),
        input: null,
        output: null,
        readFile: unavailable("readFile"),
        stat: unavailable("stat"),
        writeFile: unavailable("writeFile"),
        appendFile: unavailable("appendFile"),
        unlink: unavailable("unlink"),
        appendFileSync: unavailable("appendFileSync"),
        readFileSync: unavailable("readFileSync")
    };
}
