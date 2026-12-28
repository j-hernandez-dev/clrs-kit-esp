import { createStructureType } from "../../../language/StructureType.js";
import { createMemoryBlocks } from "../../../runtime/memory/MemoryBlocks.js";
import { createMemoryBytes } from "../../../runtime/memory/MemoryBytes.js";
import { createMemoryErrors } from "../../../runtime/memory/MemoryErrors.js";
import { createMemoryInspection } from "../../../runtime/memory/MemoryInspection.js";
import { createMemoryLoans } from "../../../runtime/memory/MemoryLoans.js";
import { createMemoryManager } from "../../../runtime/memory/MemoryManager.js";
import { createMemoryOwners } from "../../../runtime/memory/MemoryOwners.js";
import { createMemoryRuntime } from "../../../runtime/memory/MemoryRuntime.js";
import { createMemorySpace } from "../../../runtime/memory/MemorySpace.js";
import { createMemoryTypes } from "../../../language/MemoryTypes.js";
import { LINES_PER_FILE } from "../RuntimeLocationInstrumentation.js";
import {
    isLibraryType, MemoryFunctionName, MemoryTypeName, StandardFunctionName
} from "../../../standard-library/LibraryNames.js";

/**
 * Lo que un programa lleva de `clrs.lib.mem`. Sin usar nada de ella no se emite
 * nada, y el JavaScript es el de siempre: tampoco puede tener punteros.
 *
 * El emisor llama a cada función con el lugar de la llamada como `this`: ver `emitPlace`.
 *
 * @param {string} programKey
 * @param {Iterable<string>} [names] las funciones y los tipos que usa
 * @param {{ isUsed?: boolean, sourceNames?: ReadonlyArray<string>|null, canRecover?: boolean }} [options]
 * `isUsed`: hace falta aunque no use ningún nombre, porque el programa tiene `*` o campos.
 * `canRecover`: usa `AfirmarError`, y puede seguir después de un error.
 * @returns {{ isUsed: boolean, createRuntime: (rules: string) => string, source: string }}
 * `createRuntime`: crea la memoria a partir de las reglas de los valores; ver `buildRuntimeValues`.
 */
export function buildMemoryFunctions(programKey, names = [], { isUsed = false, sourceNames = null, canRecover = false } = {}) {
    const used = [...names];
    const memory = `memory_${programKey}`;
    const keyOf = name => Object.keys(MemoryTypeName).find(key => MemoryTypeName[key] === name);

    if (!isUsed && used.length === 0) {
        return { isUsed: false, createRuntime: () => "", source: "" };
    }

    return {
        isUsed: true,
        createRuntime: rules => `const ${memory} = (${createMemoryRuntime.toString()})({
    names: ${JSON.stringify(MemoryFunctionName)},
    typeNames: ${JSON.stringify(MemoryTypeName)},
    floorName: ${JSON.stringify(StandardFunctionName.FLOOR)},
    rules: ${rules},
    createTypes: ${createMemoryTypes.toString()},
    createStructure: ${createStructureType.toString()},
    createSpace: ${createMemorySpace.toString()},
    createBytes: ${createMemoryBytes.toString()},
    createBlocks: ${createMemoryBlocks.toString()},
    createLoans: ${createMemoryLoans.toString()},
    createErrors: ${createMemoryErrors.toString()},
    createManager: ${createMemoryManager.toString()},
    createOwners: ${createMemoryOwners.toString()},
    createInspection: ${createMemoryInspection.toString()},
    currentLocation: () => currentRuntimeLocation_${programKey}(),
    linesPerFile: ${LINES_PER_FILE},
    sourceNames: ${JSON.stringify(sourceNames)},
    canRecover: ${canRecover}
});
`,
        source: `
// MEMORY

${used.map(name => isLibraryType(name)
        ? `const ${name} = ${memory}.types.${keyOf(name)};`
        : `const ${name} = ${memory}.functions.${name};`).join("\n")}
`
    };
}
