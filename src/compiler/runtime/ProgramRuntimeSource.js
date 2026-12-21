import { normalizeGenerationContext } from "../GenerationContext.js";
import { buildRuntimeArrays } from "./source/RuntimeArraySource.js";
import { buildRuntimeControl, buildRuntimeDebugger } from "./source/RuntimeDebugSource.js";
import { buildRuntimeEnd, runtimeDependencies } from "./source/RuntimeFramingSource.js";
import { buildRuntimeInput, buildRuntimeSeed } from "./source/RuntimeInputSource.js";
import { buildRuntimeLoops } from "./source/RuntimeLoopSource.js";
import { buildRuntimeState, declareRuntimeState } from "./source/RuntimeStateSource.js";
import { buildLocationTracking, buildTraceSource } from "./source/RuntimeTraceSource.js";
import { standardFunctionsSource } from "./source/StandardFunctionsSource.js";

/**
 * Ensambla el runtime que se incluye en el entry JS; no carga ni ejecuta ese código.
 *
 * @param {any} context
 * @param {{ sources?: { names: ReadonlyArray<string> }|null }} [options]
 * `sources`: tabla de archivos de un programa enlazado.
 */
export function buildProgramRuntime(context, { sources = null } = {}) {
    const { programKey } = normalizeGenerationContext(context);
    const sourceNames = sources?.names ?? null;
    const multiFile = Array.isArray(sourceNames) && sourceNames.length > 1;

    return {
        dependencies: runtimeDependencies,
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
            standardFunctionsSource,
        endProgram: buildRuntimeEnd(programKey, { sourceNames: multiFile ? sourceNames : null })
    };
}
