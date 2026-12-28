import { createTestingRuntime } from "../../../runtime/testing/TestingRuntime.js";
import { createTestingValues } from "../../../runtime/testing/TestingValues.js";
import { TestingFunctionName as T } from "../../../standard-library/LibraryNames.js";

/** El método del runtime que ejecuta cada función pública. */
const METHODS = Object.freeze({
    [T.ASSERT_EQUAL]: "assertEqual",
    [T.ASSERT_NOT_EQUAL]: "assertNotEqual",
    [T.ASSERT_TRUE]: "assertTrue",
    [T.ASSERT_FALSE]: "assertFalse",
    [T.ASSERT_CLOSE]: "assertClose",
    [T.ASSERT_CONTAINS]: "assertContains",
    [T.ASSERT_ERROR]: "assertError",
    [T.FAIL_TEST]: "failTest",
    [T.SKIP_TEST]: "skipTest",
    [T.SET_INPUT]: "setInput",
    [T.GET_OUTPUT]: "getOutput"
});

/**
 * Las funciones de `clrs.lib.tst` que usa el programa. Sin ninguna no se
 * emite nada, y el JavaScript es el de siempre.
 *
 * El emisor las llama con `.call(ubicación, …)`: `this` es la ubicación de la
 * llamada. Desde una variable que guarda la función no la reciben, y vale la
 * última ubicación registrada.
 *
 * @param {string} programKey
 * @param {Iterable<string>} [names]
 * @param {{ isTestProgram?: boolean, memory?: boolean }} [options]
 * `isTestProgram`: el programa se carga para probarlo. Lleva siempre el
 * runtime, y lo que escribe se guarda en vez de mostrarse.
 * `memory`: usa `clrs.lib.mem`, y un error atrapado puede dejar bloques a medias.
 * @returns {{ source: string, isUsed: boolean, capturesOutput: boolean }}
 * `capturesOutput`: hay que guardar lo que escribe el programa.
 */
export function buildTestingFunctions(programKey, names = [], { isTestProgram = false, memory = false } = {}) {
    const used = new Set(names);
    const functions = Object.keys(METHODS).filter(name => used.has(name));
    const capturesOutput = isTestProgram || used.has(T.GET_OUTPUT);

    if (functions.length === 0 && !isTestProgram) {
        return { source: "", isUsed: false, capturesOutput };
    }

    return {
        isUsed: true,
        capturesOutput,
        source: `
// TESTING

const testing_${programKey} = (${createTestingRuntime.toString()})({
    names: ${JSON.stringify(T)},
    values: (${createTestingValues.toString()})(values_${programKey}),
    isTestProgram: ${isTestProgram},
    describeError: error => runtimeErrorMessage_${programKey}(error),
    isCancellation: error => error != null && error === runtimeGuiCancellation_${programKey},
    recover: () => {
        const scope = runtimeGuiContext_${programKey}?.getStore();
        if (scope) { scope.failed = false; }
    }${memory ? `,
    protect: memory_${programKey}.protect` : ""}
});

${functions.map(name => `function ${name}(...args) {
    return testing_${programKey}.${METHODS[name]}(this ?? currentRuntimeLocation_${programKey}(), args);
}`).join("\n\n")}
`
    };
}
