import vm from "node:vm";

import { createValueRules } from "../../src/language/ValueRules.js";
import { createMemoryManager } from "../../src/runtime/memory/MemoryManager.js";
import { createMemorySpace } from "../../src/runtime/memory/MemorySpace.js";
import { createMemoryTypes } from "../../src/runtime/memory/MemoryTypes.js";
import {
    MemoryFunctionName, MemoryTypeName, StandardFunctionName
} from "../../src/standard-library/LibraryNames.js";

/** Los lugares son números de línea. */
const describePlace = line => `la línea ${line}`;

/** Una memoria vacía y sus tipos, como los tendrá un programa. */
export function createMemory({ limit } = {}) {
    const values = createValueRules();
    const types = createMemoryTypes({ names: MemoryTypeName, floorName: StandardFunctionName.FLOOR, values });
    const memory = createMemoryManager({
        names: MemoryFunctionName, values, createSpace: createMemorySpace, describePlace, limit
    });

    return { memory, types };
}

/**
 * Lo mismo, a partir del texto de cada pieza y en otro contexto de JavaScript: así
 * viajan en un programa, donde no existe nada de sus módulos.
 */
export function createMemoryFromSource() {
    return vm.runInNewContext(`
        const values = (${createValueRules})();
        const types = (${createMemoryTypes})({ names, floorName, values });
        const memory = (${createMemoryManager})({
            names: functions, values, createSpace: ${createMemorySpace}, describePlace: line => "la línea " + line
        });
        ({ memory, types });
    `, { names: MemoryTypeName, functions: MemoryFunctionName, floorName: StandardFunctionName.FLOOR });
}
