/**
 * Oráculo empírico para el banco de referencia del analizador de complejidad.
 *
 * Ejecuta de verdad una función CLRS, con la máquina virtual del SDK, y cuenta lo que le cuesta: un paso por cada instrucción,
 * cada condición y cada vuelta de un ciclo, y aparte lo que trabajan las bibliotecas. Agotar el presupuesto no prueba que un
 * programa no termine.
 */
import { NodeTypes } from "../../src/ast/core/NodeTypes.js";
import { withLibraries } from "./LibraryPrograms.js";
import { parseSource } from "./ProgramReader.js";
import { askTestingProgram } from "./TestingProgram.js";
export { checkGrowth, DEFAULT_GROWTH_TOLERANCE } from "./EmpiricalGrowth.js";

export const DEFAULT_STEP_BUDGET = 3_000_000;

/** Separa lo que escribe el programa de lo que se quiere saber después. Ningún programa del banco la escribe. */
const END_OF_CALL = "── fin de la llamada ──";

/**
 * @typedef {{
 *   status: "returned"|"exhausted"|"error", limit?: "depth", steps: number, locationSteps: number, librarySteps: number,
 *   value?: any, args?: any[], alias?: number, output?: string[], error?: Error
 * }} Measured `args` son los argumentos al terminar, y `alias`, cuál de ellos es el arreglo que devuelve, o -1.
 */

/**
 * Prepara `functionName` de un programa CLRS para llamarla y contar lo que cuesta.
 *
 * @param {string | string[]} source
 * @param {string} functionName
 * @param {{ maxDepth?: number, marker?: string }} options `marker`: una función del programa. Sólo cuenta lo que ocurre entre sus
 *   dos primeras llamadas: así se prepara, por ejemplo, una lista sin que forme parte de lo medido.
 */
export async function compileMeasuredFunction(source, functionName, { maxDepth, marker } = {}) {
    if (maxDepth != null && (!Number.isSafeInteger(maxDepth) || maxDepth < 1)) {
        throw new RangeError("La profundidad debe ser un entero positivo.");
    }

    const text = withLibraries(Array.isArray(source) ? source.join("\n") : String(source));
    const isDeclared = parseSource(text).ast.statements.some(statement =>
        statement.type === NodeTypes.FUNCTION_DECLARATION && statement.identifier?.name === functionName);

    if (!isDeclared) {
        throw new Error(`No existe la función ${functionName}.`);
    }

    return Object.freeze({
        functionName,
        /** @returns {Promise<Measured>} */
        async invoke(args, { budget = DEFAULT_STEP_BUDGET } = {}) {
            if (!Number.isSafeInteger(budget) || budget <= 0) {
                throw new RangeError("El presupuesto de pasos debe ser un entero positivo.");
            }

            const { lines, names } = writeCall(functionName, args);
            const { status, steps, work, written, error } = await askTestingProgram("measure", {
                source: `${text}\n${lines.join("\n")}\n`, budget, depth: maxDepth, marker
            });
            const counts = { steps: steps + work, locationSteps: steps, librarySteps: work };

            if (status === "error") {
                return { status, ...counts, error: new Error(error) };
            }
            if (status !== "returned") {
                return { status: "exhausted", ...(status === "depth" ? { limit: status } : {}), ...counts };
            }

            const end = written.lastIndexOf(END_OF_CALL);
            const [value, ...rest] = written.slice(end + 1).map(readWritten);

            return {
                status, ...counts, value,
                args: rest.slice(0, names.length),
                alias: rest.slice(names.length).indexOf(true),
                output: written.slice(0, end)
            };
        }
    });
}

/** Las líneas que llaman a la función y escriben después lo que devolvió y cómo quedaron sus argumentos. */
function writeCall(functionName, args) {
    const lines = [];
    const known = new Map();
    const write = value => {
        if (!Array.isArray(value)) { return writeSimple(value); }
        // El mismo arreglo en dos sitios sigue siendo uno solo.
        if (!known.has(value)) {
            const items = value.map(write);

            known.set(value, `clrsArreglo${known.size + 1}`);
            lines.push(`${known.get(value)} = [${items.join(", ")}]`);
        }

        return known.get(value);
    };
    const names = args.map((value, index) => {
        const name = `clrsArgumento${index + 1}`;

        lines.push(`${name} = ${write(value)}`);
        return name;
    });

    lines.push(
        `clrsResultado = ${functionName}(${names.join(", ")})`,
        `escribir "${END_OF_CALL}"`,
        "escribir clrsResultado",
        ...names.map(name => `escribir ${name}`),
        ...names.map((name, index) => Array.isArray(args[index]) ? `escribir clrsResultado == ${name}` : "escribir FALSO")
    );

    return { lines, names };
}

function writeSimple(value) {
    switch (value) {
        case null: return "NULO";
        case true: return "VERDAD";
        case false: return "FALSO";
        default: return typeof value === "number" && value < 0 ? `(${value})` : JSON.stringify(value);
    }
}

/** Un valor escrito por CLRS. Lo que no es un número, un valor lógico o un arreglo de ellos se queda como texto. */
function readWritten(text) {
    try {
        return JSON.parse(text.replaceAll("VERDAD", "true").replaceAll("FALSO", "false").replaceAll("NULO", "null"));
    } catch {
        return text;
    }
}

/**
 * Ejecuta la función para cada tamaño con entradas recién generadas.
 *
 * @param {{ invoke: Function }} compiled
 * @param {{ sizes: readonly number[], input: (size: number) => unknown[], budget?: number }} options
 */
export async function measureSteps(compiled, { sizes, input, budget }) {
    return Object.freeze(await Promise.all(sizes.map(async size => {
        const { status, steps, locationSteps, librarySteps, error = null } = await compiled.invoke(input(size), { budget });

        return Object.freeze({ size, steps, locationSteps, librarySteps, status, error });
    })));
}
