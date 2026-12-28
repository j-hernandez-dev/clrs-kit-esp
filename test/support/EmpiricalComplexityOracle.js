/**
 * Oráculo empírico para el banco de referencia del analizador de complejidad.
 *
 * Compila una función CLRS con el generador JavaScript real del producto y la
 * ejecuta en este mismo proceso. Cada marcador de ubicación que el generador
 * emite antes de una instrucción, de una condición o del incremento de un
 * ciclo cuenta como un paso. El trabajo adicional de la biblioteca se
 * registra por separado. Agotar el presupuesto no prueba no terminación.
 * Vive en `test/` a propósito: el núcleo de complejidad no puede depender del
 * compilador ni del runtime (`scripts/architecture/module-policy.mjs`).
 */
import { isMainThread, Worker } from "node:worker_threads";
import { NodeTypes } from "../../src/ast/core/NodeTypes.js";
import { DEFAULT_GENERATION_CONTEXT } from "../../src/compiler/GenerationContext.js";
import { JavaScriptGenerator } from "../../src/compiler/JavaScriptGenerator.js";
import { JavaScriptIdentifierResolver } from "../../src/compiler/JavaScriptIdentifierResolver.js";
import { buildProgramRuntime } from "../../src/compiler/runtime/ProgramRuntimeSource.js";
import { RuntimeLocationInstrumentation } from "../../src/compiler/runtime/RuntimeLocationInstrumentation.js";
import { RuntimeStateInstrumentation } from "../../src/compiler/runtime/RuntimeStateInstrumentation.js";
import { JavaScriptExpressionVisitor } from "../../src/compiler/visitors/JavaScriptExpressionVisitor.js";
import { JavaScriptStatementVisitor } from "../../src/compiler/visitors/JavaScriptStatementVisitor.js";
import { instrumentLibrary, instrumentMemory, wrapOperation } from "./EmpiricalLibraryMeter.js";
import { parseSource } from "../../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../../src/semantic/SemanticAnalyzer.js";
import { LibraryModule } from "../../src/standard-library/LibraryNames.js";
import { withLibraries } from "./LibraryPrograms.js";
export { checkGrowth, DEFAULT_GROWTH_TOLERANCE } from "./EmpiricalGrowth.js";

export const DEFAULT_STEP_BUDGET = 3_000_000;

const STEP_HOOK = "__clrsOracleStep";
const AsyncFunction = (async () => {}).constructor;

let compiledPrograms = 0;

class DepthBudgetExceeded extends Error {}

// Activar sólo al explorar reescrituras: una reducción puede invalidar
// la condición de salida antes de agotar el presupuesto de instrucciones.
class BoundedFrames extends RuntimeStateInstrumentation {
    enterFrame(declaration) {
        return "__clrsMeter.enter();\n" + super.enterFrame(declaration);
    }

    leaveFrame() {
        return "__clrsMeter.leave();\n" + super.leaveFrame();
    }
}

/** Avisa de cada llamada a la función que marca dónde empieza y dónde termina lo que se mide. */
class MarkedFrames extends RuntimeStateInstrumentation {
    constructor(marker) {
        super();
        this.marker = marker;
    }

    enterFrame(declaration) {
        return (declaration.identifier.name === this.marker ? "__clrsMeter.mark();\n" : "") + super.enterFrame(declaration);
    }
}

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
 * @param {{maxDepth?: number, marker?: string}} options
 * `marker`: una función del programa. Sólo cuenta lo que ocurre entre sus dos primeras llamadas:
 * así se prepara, por ejemplo, una lista sin que forme parte de lo medido.
 */
export async function compileMeasuredFunction(source, functionName, { maxDepth, marker } = {}) {
    if (maxDepth != null && (!Number.isSafeInteger(maxDepth) || maxDepth < 1)) {
        throw new RangeError("La profundidad debe ser un entero positivo.");
    }
    const text = withLibraries(Array.isArray(source) ? source.join("\n") : String(source));
    const { ast } = parseSource(text);
    const semanticModel = new SemanticAnalyzer().analyze(ast);
    const declaration = ast.statements.find(statement =>
        statement.type === NodeTypes.FUNCTION_DECLARATION &&
        statement.identifier?.name === functionName
    );

    if (declaration == null) {
        throw new Error(`No existe la función ${functionName}.`);
    }

    const generationContext = DEFAULT_GENERATION_CONTEXT;
    const expressionVisitor = new JavaScriptExpressionVisitor();
    const generator = new JavaScriptGenerator({
        expressionVisitor,
        statementVisitor: new JavaScriptStatementVisitor(expressionVisitor, {
            runtimeState: marker != null ? new MarkedFrames(marker) : maxDepth == null ? undefined : new BoundedFrames(),
            runtimeLocations: new RuntimeLocationInstrumentation({ markerName: STEP_HOOK })
        })
    });
    const userCode = generator.emitProgram(ast, { semanticModel, generationContext });
    const emittedName = new JavaScriptIdentifierResolver(semanticModel)
        .resolve(declaration.identifier);
    const { usesMemory } = semanticModel;
    const { library } = buildProgramRuntime(generationContext, {
        usesMemory, memoryNames: semanticModel.usedFunctions(LibraryModule.MEMORY)
    });
    // La biblioteca termina abriendo el try del programa. El marcador se
    // inyecta desde el visitor: no se sustituyen coincidencias en literales.
    const body = instrumentLibrary(usesMemory ? instrumentMemory(library) : library) + "\n" + userCode +
        `\nreturn ${emittedName};\n} catch (error) { throw error; }\n`;
    const sandbox = createSandbox();
    const factory = new AsyncFunction(...Object.keys(sandbox), "__clrsMeter", STEP_HOOK, body);

    return Object.freeze({
        functionName,
        program: Object.freeze({ id: ++compiledPrograms, source: text, functionName, maxDepth, marker }),
        async invoke(args, { budget = DEFAULT_STEP_BUDGET, onWrite } = {}) {
            if (!Number.isSafeInteger(budget) || budget <= 0) {
                throw new RangeError("El presupuesto de pasos debe ser un entero positivo.");
            }
            // Un entorno nuevo por entrada: ni los globales mutables ni los
            // contadores pueden compartir estado entre tamaños o escenarios.
            let locationSteps = 0;
            let librarySteps = 0;
            /** Lo que se contó hasta cada marca. */
            const marks = [];
            const location = () => {
                locationSteps += 1;
                if (locationSteps + librarySteps > budget) {
                    throw new StepBudgetExceeded(budget);
                }
            };
            const tick = count => {
                if (!Number.isSafeInteger(count) || count < 0) {
                    throw new Error("No se puede medir la operación de biblioteca.");
                }
                librarySteps += count;
                if (locationSteps + librarySteps > budget) {
                    throw new StepBudgetExceeded(budget);
                }
            };
            let depth = 0;
            const meter = {
                tick, wrap: (name, fn) => wrapOperation(name, fn, tick),
                enter() {
                    if (++depth > maxDepth) {
                        throw new DepthBudgetExceeded();
                    }
                },
                leave() { depth -= 1; },
                mark() { marks.push([locationSteps, librarySteps]); }
            };
            const counts = () => {
                const [from, to] = marker == null ? [[0, 0], [locationSteps, librarySteps]] : marks;
                const [locations, operations] = [0, 1].map(index => (to ?? [locationSteps, librarySteps])[index] - (from?.[index] ?? 0));

                return { steps: locations + operations, locationSteps: locations, librarySteps: operations };
            };

            try {
                const context = onWrite ? createSandbox(onWrite) : sandbox;
                const target = await factory(...Object.values(context), meter, location);
                // La carga de globales también está acotada, pero no forma
                // parte del trabajo de la función bajo prueba.
                locationSteps = 0;
                librarySteps = 0;
                marks.length = 0;
                const value = await target(...args);
                return { status: "returned", ...counts(), value };
            } catch (error) {
                if (error instanceof DepthBudgetExceeded) {
                    return { status: "exhausted", limit: "depth", ...counts() };
                }
                if (error instanceof StepBudgetExceeded) {
                    return { status: "exhausted", ...counts() };
                }
                // Una recursión lineal en un tamaño grande no cabe en la pila de
                // Node: no hay medida, pero el programa no es incorrecto.
                if (error instanceof RangeError && /call stack/u.test(error.message)) {
                    return { status: "exhausted", limit: "stack", ...counts() };
                }
                return { status: "error", ...counts(), error };
            }
        }
    });
}

/**
 * Ejecuta la función para cada tamaño con entradas recién generadas.
 *
 * `node:test` sigue cada promesa de una prueba para saber a cuál pertenece, y
 * el programa compilado espera una en casi cada paso: contarlos ahí multiplica
 * por varias veces su tiempo. Por eso se cuentan en un hilo aparte.
 *
 * @param {{ invoke: Function, program: object }} compiled
 * @param {{ sizes: number[], input: (size: number) => unknown[], budget?: number }} options
 */
export async function measureSteps(compiled, { sizes, input, budget }) {
    const runs = sizes.map(size => ({ size, args: input(size) }));

    return isMainThread
        ? measurementThread.measure({ program: compiled.program, runs, budget })
        : countSteps(compiled, runs, budget);
}

/** Un solo hilo por proceso; no lo mantiene vivo cuando ya no hay nada que medir. */
const measurementThread = {
    worker: null,
    requests: 0,
    pending: new Map(),

    measure(request) {
        const worker = this.worker ??= this.start();
        const id = ++this.requests;

        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            worker.ref();
            worker.postMessage({ id, ...request });
        });
    },

    start() {
        const worker = new Worker(new URL("./MeasurementThread.js", import.meta.url), { execArgv: [] });

        worker.on("message", ({ id, measurements, error }) => {
            const { resolve, reject } = this.pending.get(id);

            this.pending.delete(id);
            if (this.pending.size === 0) {
                worker.unref();
            }
            if (measurements) {
                resolve(measurements);
            } else {
                reject(error);
            }
        });
        worker.on("error", error => {
            this.pending.forEach(({ reject }) => reject(error));
            this.pending.clear();
            this.worker = null;
        });
        return worker;
    }
};

export async function countSteps(compiled, runs, budget) {
    const measurements = [];

    for (const { size, args } of runs) {
        const result = await compiled.invoke(args, { budget });

        measurements.push(Object.freeze({
            size,
            steps: result.steps,
            locationSteps: result.locationSteps,
            librarySteps: result.librarySteps,
            status: result.status,
            error: result.error ?? null
        }));
    }

    return Object.freeze(measurements);
}

/**
 * Entorno mínimo del runtime. Los programas del catálogo no usan archivos ni
 * entrada interactiva; cualquier intento se reporta como error.
 */
function createSandbox(onWrite) {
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
            log: onWrite ?? silent,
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
        openSync: unavailable("openSync"),
        readFileSync: unavailable("readFileSync")
    };
}
