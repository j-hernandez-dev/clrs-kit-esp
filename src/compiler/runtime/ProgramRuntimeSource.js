import { normalizeGenerationContext } from "../GenerationContext.js";
import { buildRuntimeArrays } from "./source/RuntimeArraySource.js";
import { buildRuntimeControl, buildRuntimeDebugger } from "./source/RuntimeDebugSource.js";
import { buildRuntimeDependencies, buildRuntimeEnd } from "./source/RuntimeFramingSource.js";
import { buildRuntimeInput, buildRuntimeSeed } from "./source/RuntimeInputSource.js";
import { buildRuntimeLoops } from "./source/RuntimeLoopSource.js";
import { buildRuntimeState, declareRuntimeState } from "./source/RuntimeStateSource.js";
import { buildLocationTracking, buildTraceSource } from "./source/RuntimeTraceSource.js";
import { buildStandardFunctions } from "./source/StandardFunctionsSource.js";

/**
 * Ensambla el runtime que se incluye en el entry JS; no carga ni ejecuta ese código.
 *
 * @param {any} context
 * @param {{
 *   sources?: { names: ReadonlyArray<string> }|null,
 *   standardFunctions?: Iterable<string>|null
 * }} [options]
 * `sources`: tabla de archivos de un programa enlazado.
 * `standardFunctions`: funciones de la biblioteca estándar que usa el
 * programa; null las incluye todas.
 */
export function buildProgramRuntime(context, { sources = null, standardFunctions = null } = {}) {
    const { programKey } = normalizeGenerationContext(context);
    const sourceNames = sources?.names ?? null;
    const multiFile = Array.isArray(sourceNames) && sourceNames.length > 1;
    const standardLibrary = buildStandardFunctions(standardFunctions);

    return {
        dependencies: buildRuntimeDependencies(standardLibrary.imports),
        library: declareRuntimeState(programKey) +
            buildRuntimeSeed(programKey) +
            buildTraceSource(programKey) +
            buildRuntimeControl(programKey) +
            buildRuntimeState(programKey) +
            buildRuntimeDebugger(programKey, { multiFile }) +
            buildLocationTracking(programKey, { sourceNames: multiFile ? sourceNames : null }) +
            buildRuntimeArrays(programKey) +
            buildRuntimeLoops(programKey) +
            buildRuntimeInput(programKey) +
            standardLibrary.source,
        endProgram: buildRuntimeEnd(programKey, { sourceNames: multiFile ? sourceNames : null })
    };
}
