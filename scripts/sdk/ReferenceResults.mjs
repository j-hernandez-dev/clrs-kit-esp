// Lo que hace la 3.0.0 con un programa: su árbol, sus errores y el resultado de ejecutarlo.
//
// El SDK debe dar exactamente lo mismo. El formato de cada resultado se explica en
// docs/sdk/programas-de-referencia.md.
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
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

/**
 * @typedef {{ files: Record<string, string>, fragment?: boolean, input?: string }} ReferenceProgram
 * `files`: ruta y texto de cada archivo; el primero es el que se analiza y se ejecuta. Con un solo
 * archivo sin `incluir`, su ruta no aparece en ningún resultado.
 * `fragment`: unas líneas de un programa, con la sangría que tenían en él.
 * `input`: lo que el programa recibe por su entrada, que después se cierra.
 */

/** La semilla de `Aleatorio` con la que se ejecuta cada programa. */
const RANDOM_SEED = 1;

/** Un programa que tarda más o escribe más no sirve de referencia: no tiene resultado de ejecución. */
const RUN_LIMITS = Object.freeze({ milliseconds: 5_000, characters: 65_536 });

/** Lo que se lee al agotarse la pila. Cuántas llamadas caben, y dónde se detiene, depende de Node y no del lenguaje. */
const STACK_OVERFLOW = /PromiseRejectCallback|Maximum call stack|a sí misma demasiadas veces/u;

/**
 * @param {ReferenceProgram} program
 * @returns {{ tree: string|null, errors: string, code: string|null }}
 * `tree` y `errors` son JSON. Sin árbol hay un error de sintaxis o de enlace. `code` es el
 * JavaScript que se ejecuta, o null si hay errores o el programa abre ventanas.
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

        return describe(ast, model, errors, null);
    }

    const linked = linkProgram({ sourceId: main, sourceCode: source, resolver: new MemorySourceResolver(files) });
    const { semanticModel, errors } = analyzeLinkedSemantics(linked);

    return describe(linked.ast, semanticModel, errors, errors.length === 0 ? createRuntimeSources(linked) : null);
}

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
 * Ejecuta el JavaScript de un programa en su propio proceso y su propia carpeta, donde puede crear archivos.
 *
 * @param {string} code
 * @param {{ directory: string, name: string, input?: string }} options
 * @returns {Promise<{ status: number, output: string, error: string }|null>}
 * null si superó los límites o agotó la pila, y no sirve de referencia.
 */
export async function runReference(code, { directory, name, input = "" }) {
    const folder = path.join(directory, name);
    const file = path.join(folder, "programa.mjs");

    await mkdir(folder);
    await writeFile(file, code);

    const child = spawn(process.execPath, [file], {
        cwd: folder, windowsHide: true, timeout: RUN_LIMITS.milliseconds,
        env: { ...process.env, CLRS_TEST_MODE: "1", CLRS_TEST_SEED: String(RANDOM_SEED) }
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

    return isReference ? { status, output: text.stdout, error: text.stderr } : null;
}
