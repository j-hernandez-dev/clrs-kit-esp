// Lo que hace la 3.0.0 con un programa: su árbol, sus errores, el resultado de ejecutarlo, sus pasos, dónde se detiene al
// depurarlo y cómo terminan sus pruebas.
//
// El SDK debe dar exactamente lo mismo. El formato de cada resultado se explica en
// docs/sdk/programas-de-referencia.md.
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { includesFiles } from "../../src/ast/core/IncludeNode.js";
import { createRuntimeSources } from "../../src/compiler/LinkedProgramSources.js";
import { JavaScriptGenerator } from "../../src/compiler/JavaScriptGenerator.js";
import { FrontendError } from "../../src/errors/FrontendErrors.js";
import { parseSource } from "../../src/language/LanguageFrontend.js";
import { analyzeLinkedSemantics } from "../../src/language/linking/LinkedSemantics.js";
import { linkProgram } from "../../src/language/linking/ProgramLinker.js";
import { MemorySourceResolver } from "../../src/language/linking/SourceResolver.js";
import { SemanticAnalyzer } from "../../src/semantic/SemanticAnalyzer.js";
import { fingerprint } from "./Fingerprint.mjs";
import { isTestFile } from "../../src/standard-library/testing/TestConventions.js";
import { TestExecutor, TestSessionProcess } from "../../src/testing/index.js";
import { compileSession, describeEvents, followingEnvironment, prepareFollowing } from "./FollowedPrograms.mjs";

/**
 * @typedef {{
 *   files: Record<string, string>, fragment?: boolean, input?: string, debug?: import("./FollowedPrograms.mjs").DebugSession
 * }} ReferenceProgram
 * `files`: ruta y texto de cada archivo; el primero es el que se analiza y se ejecuta. Con un solo
 * archivo sin `incluir`, su ruta no aparece en ningún resultado. Si es la de un archivo de pruebas,
 * también se ejecutan.
 * `fragment`: unas líneas de un programa, con la sangría que tenían en él.
 * `input`: lo que el programa recibe por su entrada, que después se cierra.
 * `debug`: lo que se pide al depurarlo.
 */

/** La semilla de `Aleatorio` con la que se ejecuta cada programa. */
const RANDOM_SEED = 1;

/** Un programa que tarda más o escribe más no sirve de referencia: no tiene resultado de ejecución. */
const RUN_LIMITS = Object.freeze({ milliseconds: 5_000, characters: 65_536 });

/** Lo que puede tardar cada paso de una prueba: menos de lo normal, para no esperar a las que no terminan. */
const TEST_STEP_MILLISECONDS = 2_500;

/** Lo que se lee al agotarse la pila. Cuántas llamadas caben, y dónde se detiene, depende de Node y no del lenguaje. */
const STACK_OVERFLOW = /PromiseRejectCallback|Maximum call stack|a sí misma demasiadas veces/u;

/**
 * @param {ReferenceProgram} program
 * @returns {{ tree: string|null, errors: string, code: string|null, program?: any }}
 * `tree` y `errors` son JSON. Sin árbol hay un error de sintaxis o de enlace. `code` es el
 * JavaScript que se ejecuta, o null si hay errores o el programa abre ventanas. `program` es lo que
 * necesitan `debugReference` y `testReference`.
 */
export function analyzeReference({ files, fragment = false }) {
    const [[main, source]] = Object.entries(files);
    let ast;

    try {
        ({ ast } = parseSource(source, { isFragment: fragment }));
    } catch (error) {
        if (!(error instanceof FrontendError)) { throw error; }
        return { tree: null, errors: describeErrors([error]), code: null };
    }

    // Un fragmento no es un programa: sus nombres pueden venir de las líneas que faltan.
    if (fragment) { return { tree: JSON.stringify(ast), errors: "[]", code: null }; }

    if (!includesFiles(ast)) {
        const { model, errors } = new SemanticAnalyzer().collect(ast);

        return withProgram(describe(ast, model, errors, null), {
            ast, rootAST: ast, semanticModel: model, sources: null, sourceCode: source, sourcePath: main
        });
    }

    const linked = linkProgram({ sourceId: main, sourceCode: source, resolver: new MemorySourceResolver(files) });
    const { semanticModel, errors } = analyzeLinkedSemantics(linked);

    const sources = errors.length === 0 ? createRuntimeSources(linked) : null;

    return withProgram(describe(linked.ast, semanticModel, errors, sources), {
        ast: linked.ast, rootAST: linked.root?.frontend.ast ?? ast, semanticModel, sources, sourceCode: source, sourcePath: main
    });
}

function withProgram(result, program) {
    return result.code != null ? { ...result, program } : result;
}

export const hasTests = program => isTestFile(program.sourcePath);

function describe(ast, semanticModel, errors, sources) {
    const isRunnable = errors.length === 0 && !semanticModel.gui?.usage.requiresGui;

    return {
        tree: ast == null ? null : JSON.stringify(ast),
        errors: describeErrors(errors),
        code: isRunnable ? new JavaScriptGenerator().generate(ast, { semanticModel, sources }).generatedCode : null
    };
}

/** Los errores, en su orden, con lo que recibe quien usa el lenguaje: ver `createLanguageDiagnostics`. */
function describeErrors(errors) {
    return JSON.stringify(errors.map(({ name, message, phase, code, location, diagnostics }) => ({
        name, message, phase, code, location,
        diagnostics: diagnostics.map(diagnostic => ({
            code: diagnostic.code, message: diagnostic.message, location: diagnostic.location,
            data: diagnostic.data, related: diagnostic.related
        }))
    })));
}

/**
 * Ejecuta las pruebas de un archivo y mide su cobertura.
 *
 * @param {any} program lo que da `analyzeReference`
 * @param {{ directory: string, name: string }} options
 * @returns {Promise<any|null>} null si alguna agotó la pila, y no sirve de referencia. Los puntos van por
 * archivo, en el orden de su texto, y la cobertura de cada prueba los nombra por su posición.
 */
export async function testReference(program, { directory, name }) {
    const folder = path.join(directory, `${name}-pruebas`);

    await mkdir(folder);

    const { results, coveragePoints } = await new TestExecutor({
        generator: new JavaScriptGenerator(),
        sessionProcess: new TestSessionProcess({ command: process.execPath, limits: { stepMs: TEST_STEP_MILLISECONDS } })
    }).execute({ program, workingDirectory: folder, measuresCoverage: true, recordsSteps: true });

    if (results.some(({ message }) => STACK_OVERFLOW.test(message ?? ""))) { return null; }

    const fileOf = sourcePath => sourcePath === program.sourcePath ? null
        : program.sources?.names[program.sources.ids.indexOf(sourcePath)] ?? null;
    const placeOf = (file, { startLine, startColumn, endLine, endColumn }) => [file, startLine, startColumn, endLine, endColumn];
    const points = coveragePoints
        .map((point, index) => ({ ...point, index, file: fileOf(point.sourcePath) }))
        .sort((left, right) => compareLists(
            [left.file ?? "", ...placeOf(0, left.location), left.kind], [right.file ?? "", ...placeOf(0, right.location), right.kind]));
    const positions = new Map(points.map(({ index }, position) => [index, position]));

    return {
        points: points.map(({ kind, name: own = null, location, file }) => [kind, own, placeOf(file, location)]),
        results: results.map(({ name: test, title, caseIndex, caseName, status, message, location, output, coverage, steps }) => ({
            name: test, title, caseIndex, caseName, status, message,
            location: location == null ? null : placeOf(location.sourceName, location), output,
            coverage: coverage == null ? null : sortCoverage(coverage, positions),
            // De la que hubo que detener, hasta dónde llegó depende del equipo.
            steps: steps == null || status === "timed-out" ? null : describeTestSteps(steps)
        }))
    };
}

/** Cuántos pasos dio una prueba y su huella: son demasiados para guardarlos. */
function describeTestSteps({ locations, flows, steps, sourceNames, isTruncated }) {
    const placeOf = position => {
        const [line, column, endLine, endColumn, source] = locations[position];

        return [sourceNames?.[source] ?? null, line, column, endLine, endColumn];
    };
    const list = steps.map(step => {
        if (typeof step === "number") { return placeOf(step); }

        const [position, flow, , frame, parent] = step;

        return [flows[flow].kind, flows[flow].functionName, frame, parent === 0 ? null : parent, placeOf(position)];
    });

    return `${list.length}${isTruncated ? "+" : ""} ${fingerprint(JSON.stringify(list))}`;
}

/** El orden de dos listas, por el primer valor en que se distinguen. */
function compareLists(left, right) {
    const index = left.findIndex((value, position) => value !== right[position]);

    return index < 0 ? 0 : left[index] < right[index] ? -1 : 1;
}

function sortCoverage(counts, positions) {
    const triples = Array.from({ length: counts.length / 3 }, (_, index) =>
        [positions.get(counts[index * 3]), counts[index * 3 + 1], counts[index * 3 + 2]]);

    return triples.sort(([left], [right]) => left - right).flat();
}

/**
 * Ejecuta el JavaScript de un programa en su propio proceso y su propia carpeta, donde puede crear archivos.
 *
 * @param {string} code
 * @param {{ directory: string, name: string, input?: string, program?: any }} options
 * @returns {Promise<{ run: { status: number, output: string, error: string }, steps: any[] }|null>}
 * null si superó los límites o agotó la pila, y no sirve de referencia. `steps` son sus pasos, en orden.
 */
export async function runReference(code, { directory, name, input = "", program = null }) {
    const result = await followReference(code, { directory, name, input, session: null });

    if (result == null) { return null; }

    const { trace, ...run } = result;

    return { run, steps: describeEvents(trace, program?.sources?.names) };
}

/**
 * Depura un programa.
 *
 * @param {string} code
 * @param {{ directory: string, name: string, input?: string, program: any, debug: import("./FollowedPrograms.mjs").DebugSession }} options
 * @returns {Promise<{ problems: (string|null)[], events: any[] }|null>} por qué no se admite cada punto de interrupción, y lo que
 * pasó, sin los pasos.
 */
export async function debugReference(code, { directory, name, input = "", program, debug }) {
    const { problems, session } = compileSession(debug, program);
    const result = await followReference(code, { directory, name: `${name}-paradas`, input, session });

    return result == null ? null
        : { problems, events: describeEvents(result.trace, program.sources?.names).filter(([kind]) => ["stopped", "output", "end"].includes(kind)) };
}

/**
 * Ejecuta un programa mientras se le sigue, con las órdenes de una sesión ya preparadas.
 *
 * @param {string} code
 * @param {{ directory: string, name: string, input: string, session: { breakpoints: any[], orders: string[], stopOnEntry: boolean }|null }} options
 * @returns {Promise<{ status: number, output: string, error: string, trace: string }|null>} null si no sirve de referencia. `trace` es lo
 * que recibe el editor: un suceso por línea.
 */
export async function followReference(code, { directory, name, input, session }) {
    const folder = path.join(directory, name);
    const file = path.join(folder, "programa.mjs");
    const trace = path.join(directory, `${name}.traza`);

    await mkdir(folder);
    await writeFile(file, prepareFollowing(code));

    const child = spawn(process.execPath, [file], {
        cwd: folder, windowsHide: true, timeout: RUN_LIMITS.milliseconds,
        env: { ...process.env, CLRS_TEST_MODE: "1", CLRS_TEST_SEED: String(RANDOM_SEED), ...followingEnvironment(trace, session) }
    });
    const text = { stdout: "", stderr: "" };

    for (const stream of ["stdout", "stderr"]) {
        child[stream].setEncoding("utf8").on("data", chunk => {
            text[stream] += chunk;
            if (text[stream].length > RUN_LIMITS.characters) { child.kill(); }
        });
    }
    // Un programa que no lee puede terminar antes de recibir la entrada.
    child.stdin.on("error", () => {});
    child.stdin.end(input);

    const status = await new Promise((resolve, reject) => child.once("error", reject).once("close", resolve));
    const isReference = !child.killed && status != null && !STACK_OVERFLOW.test(text.stderr);

    return isReference
        ? { status, output: text.stdout, error: text.stderr, trace: await readFile(trace, "utf8") }
        : null;
}
