// Las reglas de los valores: índices, textos y salida.
import { createValueRules } from "../../../language/ValueRules.js";

/**
 * El programa, el depurador y las pruebas usan las mismas; ver `createValueRules`.
 *
 * @param {string} programKey
 * @param {ReturnType<typeof import("./MemoryFunctionsSource.js").buildMemoryFunctions>|null} [memory]
 */
export function buildRuntimeValues(programKey, memory = null) {
    const names = ["add", "asValue", "called", "isIndex", "readCell", "readItem", "toText", "writeCell", "writeItem",
        ...(memory?.isUsed ? ["addressOf", "addressOfField", "advance", "callMethod", "compare", "defineStructure", "discard", "elementAt", "elementBehind",
            "findElement", "globalOwners", "handOver", "isEqual", "openOwners", "outsideArray", "passed", "present", "readElementField", "readField", "readPointer", "subtract", "transfer",
            "transferField", "transferItem", "transferPointer", "unowned", "unshared", "writeElementField", "writeField", "writePointer"] : [])];

    const rules = `(${createValueRules.toString()})()`;

    return `${memory?.isUsed ? memory.createRuntime(rules) : ""}const values_${programKey} = ${memory?.isUsed ? `memory_${programKey}.values` : rules};
const { ${names.map(name => `${name}: ${name}_${programKey}`).join(", ")} } = values_${programKey};

/** El valor que devuelve una función; lo que siga en la línea ya es de quien la llamó. */
function returnTo_${programKey}(location, value) {
    const guiContext = runtimeGuiContext_${programKey}?.getStore();

    runtimeLocation_${programKey} = location;
    if (guiContext) { guiContext.location = location; }

    return value;
}
`;
}

/**
 * `escribir`.
 *
 * @param {string} programKey
 * @param {{ capturesOutput?: boolean, isTestProgram?: boolean }} [options]
 * `capturesOutput`: guarda lo que escribe el programa, para `ObtenerSalida`.
 * `isTestProgram`: además de guardarlo, no lo muestra.
 */
export function buildRuntimeOutput(programKey, { capturesOutput = false, isTestProgram = false } = {}) {
    const steps = [
        `const text = items.map(toText_${programKey}).join(" ");`,
        ...(capturesOutput ? [`testing_${programKey}.recordOutput(text);`] : []),
        ...(isTestProgram ? [] : ["console.log(text);"])
    ];

    return `// OUTPUT

function writeLine_${programKey}(...items) {
${steps.map(step => `    ${step}`).join("\n")}
}

`;
}
