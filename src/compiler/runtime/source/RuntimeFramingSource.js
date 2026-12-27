// Imports y cierre de un programa JavaScript autónomo.
import { buildProcessExit } from "../../../runtime/ProcessExitSource.js";

const FILE_IMPORTS = Object.freeze(["readFile", "stat", "writeFile", "appendFile", "unlink"]);

/**
 * @param {ReadonlySet<string>} fileImports nombres de `fs/promises` que usan
 * las funciones de archivos del programa.
 */
export function buildRuntimeDependencies(fileImports) {
    const names = FILE_IMPORTS.filter(name => fileImports.has(name));

    return `
// @ts-nocheck
import { createInterface } from 'node:readline/promises'
import { stdin as input, stdout as output } from 'node:process'
${names.length === 0 ? "" : `import { ${names.join(", ")} } from 'fs/promises';
`}import { appendFileSync, openSync, readFileSync } from 'node:fs';

`;
}

/**
 * @param {string} programKey
 * @param {{ sourceNames?: ReadonlyArray<string>|null, testing?: boolean, memory?: boolean }} [options]
 * Nombres relativos de los archivos de un programa enlazado, por índice.
 * `testing`: el programa usa la biblioteca de pruebas. `memory`: la de memoria, y si al terminar
 * bien queda algo sin liberar, lo avisa por la salida de errores.
 */
export function buildRuntimeEnd(programKey, { sourceNames = null, testing = false, memory = false } = {}) {
    const multiFile = Array.isArray(sourceNames) && sourceNames.length > 1;

    return `
finishRuntimeTrace_${programKey}("correct");
${memory ? `const unreleased_${programKey} = memory_${programKey}.describeUnreleased();
if (unreleased_${programKey} !== null) { console.error("\\n" + unreleased_${programKey}); }
` : ""}await exitProgram_${programKey}(0);
} catch (error) {
${testing ? `// Omitir la prueba termina el programa sin un error.
if (error?.clrsTest?.status === "skipped") {
    finishRuntimeTrace_${programKey}("correct");
    console.error("○ " + error.clrsTest.heading + (error.message === "" ? "" : ": " + error.message));
    await exitProgram_${programKey}(0);
}
` : ""}finishRuntimeTrace_${programKey}(error?.clrsInputCancelled === true ? "cancelled" : "error");
printError_${programKey}(error);
await exitProgram_${programKey}(70);
}

${buildProcessExit(`exitProgram_${programKey}`)}
function printError_${programKey}(error) {
    if (error?.clrsInputCancelled === true) {
        console.error("■ Ejecución cancelada durante la entrada.");
        return;
    }
    const message = runtimeErrorMessage_${programKey}(error)${testing ? '.replaceAll("\\n", "\\n  ")' : ""};
    const location = error?.location ?? currentRuntimeLocation_${programKey}();
    const locationMessage = runtimeLocationMessage_${programKey}(location);

    console.error(
        \`✕ ${testing ? '${error?.clrsTest?.heading ?? "Error de ejecución"}' : "Error de ejecución"}\\n\\n\` +
        \`  \${message}\` +
        locationMessage
    );

    if (process.env.CLRS_DEBUG === "1") {
        const developerLocation = developerRuntimeLocation_${programKey}(location);

        console.error(
            \`\\n\\n[developer][runtime]\\n\` +
            developerLocation +
            // @ts-ignore
            \`\${error?.stack ?? String(error)}\`
        );
    }
}

${runtimeErrorMessages(programKey)}

${multiFile ? `// Una declaración de función: el error puede ocurrir antes de esta línea.
function runtimeSourceName_${programKey}(index) {
    return ${JSON.stringify(sourceNames)}[index] ?? null;
}

` : ""}function runtimeLocationMessage_${programKey}(location) {
    if (location?.startLine == null) {
        return "";
    }

    const column = location.startColumn == null
        ? ""
        : \`, columna \${location.startColumn}\`;
${multiFile ? `    const source = runtimeSourceName_${programKey}(location.sourceIndex);

    if (source != null) {
        return \`\\n  Archivo \${source}, línea \${location.startLine}\${column}\`;
    }
` : ""}
    return \`\\n  Línea \${location.startLine}\${column}\`;
}

function developerRuntimeLocation_${programKey}(location) {
    if (location?.startLine == null) {
        return "";
    }

    const column = location.startColumn == null
        ? ""
        : \`, column \${location.startColumn}\`;

    return \`CLRS location: line \${location.startLine}\${column}\\n\`;
}
`;
}

/**
 * Una carga del programa para probarlo: ver `buildProgramRuntime`. Devuelve el
 * error que impidió cargarlo, o nada si llegó a ejecutar la prueba. Con
 * `$clrs$recordStep` entrega cada paso a quien lo carga, con los mismos eventos
 * que la traza.
 */
export function buildTestProgramStart() {
    return `export async function loadTestProgram($clrs$runTest, $clrs$recordStep = null) {
`;
}

/**
 * Al depurar, la pausa inicial es de la prueba: el código de fuera de las
 * funciones y el que da los casos no la consumen. Ver `startDebugging`.
 *
 * La cobertura son dos contadores por punto: en una condición, las veces que
 * se cumplió y las que no. Empiezan de cero en cada carga.
 */
export function buildTestProgramState(programKey, coveragePointCount) {
    return `runtimeDebugEntryConfigured_${programKey} = true;
const testCoverage_${programKey} = new Float64Array(${coveragePointCount * 2});

function countTestCoverage_${programKey}(index) {
    testCoverage_${programKey}[index * 2] += 1;
}

function countTestCondition_${programKey}(index, value) {
    testCoverage_${programKey}[index * 2 + (value ? 0 : 1)] += 1;

    return value;
}

/** Sólo los puntos alcanzados, como ternas: el punto y sus dos contadores. */
function readTestCoverage_${programKey}() {
    const counts = [];

    for (let index = 0; index < testCoverage_${programKey}.length; index += 2) {
        const first = testCoverage_${programKey}[index];
        const second = testCoverage_${programKey}[index + 1];

        if (first > 0 || second > 0) { counts.push(index / 2, first, second); }
    }

    return counts;
}

`;
}

/**
 * @param {string} programKey
 * @param {ReadonlyMap<string, string>} functions nombre público y emitido
 * @param {{ isGui?: boolean }} [options]
 */
export function buildTestProgramCall(programKey, functions, { isGui = false } = {}) {
    const entries = [...functions].map(([name, emitted]) => `${JSON.stringify(name)}: ${emitted}`);

    return `
await $clrs$runTest({
    functions: { ${entries.join(", ")} },
    testing: testing_${programKey},
    describeFailure: describeTestFailure_${programKey},
    readCoverage: readTestCoverage_${programKey},
    startSteps() {
        // Cargar el programa y dar los casos no son pasos de la prueba.
        runtimeTraceCount_${programKey} = 0;
        runtimeTraceTruncated_${programKey} = false;
        $clrs$recordStep?.({ type: "start" });
    },
    startDebugging() {
        // Volver a leer el canal configura la pausa inicial desde aquí.
        runtimeDebugEntryConfigured_${programKey} = false;
        runtimeControlSequence_${programKey} = 0;
        runtimeControlReadAt_${programKey} = -Infinity;
        if (runtimeControlPath_${programKey} != null) { readRuntimeControl_${programKey}(); }
    },
    settle: async () => { ${isGui ? "await $clrs$gui$session.settle();" : ""} }
});
`;
}

export function buildTestProgramEnd(programKey) {
    return `
} catch (error) {
    return describeTestFailure_${programKey}(error);
}

function describeTestFailure_${programKey}(error) {
    const message = runtimeErrorMessage_${programKey}(error);

    return {
        status: error?.clrsTest?.status ?? "errored",
        message,
        location: error?.location ?? currentRuntimeLocation_${programKey}()
    };
}

${runtimeErrorMessages(programKey)}
}
`;
}

/** El mensaje en español de un error de ejecución. */
function runtimeErrorMessages(programKey) {
    return `function runtimeErrorMessage_${programKey}(error) {
    const message = String(error?.message);
    // JavaScript menciona las variables y las funciones del programa con su nombre codificado.
    const nameIn = pattern => {
        const name = pattern.exec(message)?.[1];

        return name == null ? null : values_${programKey}.decodeName(name) ?? name;
    };

    switch (error?.name) {
        case "CLRSUserError":
            return message;
        case "TypeError": {
            const name = nameIn(/^(\\S+) is not a function$/u);

            return name == null
                ? "El programa intentó realizar una operación con un valor incompatible."
                : \`«\${name}» no es una función, así que no se puede llamar.\`;
        }
        case "ReferenceError": {
            const name = nameIn(/^Cannot access '(\\$clrs\\S+)' before initialization$/u);

            return name == null
                ? "El programa intentó utilizar un identificador que no está disponible."
                : \`La variable «\${name}» se usó antes de asignarle un valor.\`;
        }
        case "RangeError":
            return /call stack/u.test(message)
                ? "Una función se llamó a sí misma demasiadas veces. Revisa si la recursión tiene un caso que la termine."
                : "El programa utilizó un valor fuera del rango permitido.";
        case "SyntaxError":
            return "El programa contiene una operación que no pudo interpretarse.";
        case "URIError":
            return "El programa utilizó una dirección con formato inválido.";
        default:
            return "El programa terminó inesperadamente.";
    }
}`;
}
