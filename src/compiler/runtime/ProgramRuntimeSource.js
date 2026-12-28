import { TestingFunctionName } from "../../standard-library/LibraryNames.js";
import { normalizeGenerationContext } from "../GenerationContext.js";
import { buildRuntimeControl, buildRuntimeDebugger } from "./source/RuntimeDebugSource.js";
import {
    buildRuntimeDependencies, buildRuntimeEnd, buildTestProgramEnd, buildTestProgramStart, buildTestProgramState
} from "./source/RuntimeFramingSource.js";
import { buildMemoryFunctions } from "./source/MemoryFunctionsSource.js";
import { buildRuntimeInput, buildRuntimeSeed } from "./source/RuntimeInputSource.js";
import { buildRuntimeLoops } from "./source/RuntimeLoopSource.js";
import { buildRuntimeState, declareRuntimeState } from "./source/RuntimeStateSource.js";
import { buildLocationTracking, buildTraceSource } from "./source/RuntimeTraceSource.js";
import { buildRuntimeOutput, buildRuntimeValues } from "./source/RuntimeValueSource.js";
import { buildStandardFunctions } from "./source/StandardFunctionsSource.js";
import { buildTestingFunctions } from "./source/TestingFunctionsSource.js";

/**
 * Ensambla el runtime que se incluye en el entry JS; no carga ni ejecuta ese código.
 *
 * @param {any} context
 * @param {{
 *   sources?: { names: ReadonlyArray<string> }|null,
 *   standardFunctions?: Iterable<string>|null,
 *   testingFunctions?: Iterable<string>,
 *   memoryNames?: Iterable<string>,
 *   usesMemory?: boolean,
 *   isTestProgram?: boolean,
 *   coveragePointCount?: number
 * }} [options]
 * `sources`: tabla de archivos de un programa enlazado.
 * `standardFunctions`: funciones de la biblioteca estándar que usa el
 * programa; null las incluye todas.
 * `testingFunctions`: las de la biblioteca de pruebas; sin ellas no se emite nada.
 * `memoryNames`: las funciones y los tipos de la biblioteca de memoria; lo mismo, salvo que
 * `usesMemory` diga que hace falta de todos modos.
 * `isTestProgram`: en lugar de un programa que se ejecuta y termina, un módulo
 * que exporta `loadTestProgram`. Cada llamada carga el programa de nuevo, con
 * sus variables recién creadas, y le entrega sus funciones a quien la hizo.
 * `coveragePointCount`: cuántos contadores de cobertura necesita ese módulo.
 */
export function buildProgramRuntime(context, { sources = null, standardFunctions = null, testingFunctions = [], memoryNames = [], usesMemory = false, isTestProgram = false, coveragePointCount = 0 } = {}) {
    const { programKey } = normalizeGenerationContext(context);
    const sourceNames = sources?.names ?? null;
    const multiFile = Array.isArray(sourceNames) && sourceNames.length > 1;
    const memory = buildMemoryFunctions(programKey, memoryNames, {
        isUsed: usesMemory, sourceNames: multiFile ? sourceNames : null, canRecover: [...testingFunctions].includes(TestingFunctionName.ASSERT_ERROR)
    });
    const standardLibrary = buildStandardFunctions(standardFunctions, `values_${programKey}`, { hasPointers: memory.isUsed });
    const testing = buildTestingFunctions(programKey, testingFunctions, { isTestProgram, memory: memory.isUsed });

    return {
        dependencies: buildRuntimeDependencies(standardLibrary.imports),
        library: (isTestProgram ? buildTestProgramStart() : "") +
            declareRuntimeState(programKey, { isTestProgram }) +
            (isTestProgram ? buildTestProgramState(programKey, coveragePointCount) : "") +
            buildRuntimeSeed(programKey) +
            buildRuntimeValues(programKey, memory) +
            buildTraceSource(programKey, { isTestProgram }) +
            buildRuntimeControl(programKey) +
            buildRuntimeState(programKey, { memory: memory.isUsed }) +
            buildRuntimeDebugger(programKey, { multiFile, memory: memory.isUsed }) +
            buildLocationTracking(programKey, { sourceNames: multiFile ? sourceNames : null }) +
            buildRuntimeLoops(programKey) +
            buildRuntimeOutput(programKey, { capturesOutput: testing.capturesOutput, isTestProgram }) +
            buildRuntimeInput(programKey, { testing: testing.isUsed }) +
            standardLibrary.source +
            testing.source +
            memory.source,
        endProgram: isTestProgram ? buildTestProgramEnd(programKey) : buildRuntimeEnd(programKey, { sourceNames: multiFile ? sourceNames : null, testing: testing.isUsed, memory: memory.isUsed })
    };
}
