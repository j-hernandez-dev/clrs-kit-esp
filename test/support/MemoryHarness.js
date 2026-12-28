import vm from "node:vm";

import { createValueRules } from "../../src/language/ValueRules.js";
import { createMemoryBlocks } from "../../src/runtime/memory/MemoryBlocks.js";
import { createMemoryBytes } from "../../src/runtime/memory/MemoryBytes.js";
import { createMemoryErrors } from "../../src/runtime/memory/MemoryErrors.js";
import { createMemoryLoans } from "../../src/runtime/memory/MemoryLoans.js";
import { createMemoryManager } from "../../src/runtime/memory/MemoryManager.js";
import { createMemoryOwners } from "../../src/runtime/memory/MemoryOwners.js";
import { createMemorySpace } from "../../src/runtime/memory/MemorySpace.js";
import { createMemoryTypes } from "../../src/language/MemoryTypes.js";
import {
    MemoryFunctionName, MemoryTypeName, StandardFunctionName
} from "../../src/standard-library/LibraryNames.js";

/** Un lugar es el número de su línea. */
const describePlace = line => `la línea ${line}`;
const group = number => String(number).replace(/\B(?=(\d{3})+$)/gu, " ");

/**
 * Una memoria vacía, sus tipos y las variables que son dueñas, como los tendrá un programa.
 * `canRecover`: ver `createMemoryOwners`.
 */
export function createMemory({ limit, canRecover } = {}) {
    const values = createValueRules();
    const types = createMemoryTypes({ names: MemoryTypeName, floorName: StandardFunctionName.FLOOR, values, group });
    const memory = createMemoryManager({
        names: MemoryFunctionName, values, createSpace: createMemorySpace, createBytes: createMemoryBytes, createBlocks: createMemoryBlocks,
        createLoans: createMemoryLoans, createErrors: createMemoryErrors, describePlace, group, limit
    });
    const owners = createMemoryOwners({ names: MemoryFunctionName, values, memory, canRecover });

    return { memory, types, owners };
}

/**
 * Lo mismo, a partir del texto de cada pieza y en otro contexto de JavaScript: así
 * viajan en un programa, donde no existe nada de sus módulos.
 */
export function createMemoryFromSource() {
    return vm.runInNewContext(`
        const values = (${createValueRules})();
        const types = (${createMemoryTypes})({ names, floorName, values, group: String });
        const memory = (${createMemoryManager})({
            names: functions, values, createSpace: ${createMemorySpace}, createBytes: ${createMemoryBytes}, createBlocks: ${createMemoryBlocks},
            createLoans: ${createMemoryLoans}, createErrors: ${createMemoryErrors}, describePlace: line => "la línea " + line, group: String
        });
        const owners = (${createMemoryOwners})({ names: functions, values, memory });
        ({ memory, types, owners });
    `, { names: MemoryTypeName, functions: MemoryFunctionName, floorName: StandardFunctionName.FLOOR });
}
