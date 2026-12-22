// Imports y cierre de un programa JavaScript autónomo.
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
`}import { appendFileSync, readFileSync } from 'node:fs';

`;
}

/**
 * @param {string} programKey
 * @param {{ sourceNames?: ReadonlyArray<string>|null }} [options]
 * Nombres relativos de los archivos de un programa enlazado, por índice.
 */
export function buildRuntimeEnd(programKey, { sourceNames = null } = {}) {
    const multiFile = Array.isArray(sourceNames) && sourceNames.length > 1;

    return `
finishRuntimeTrace_${programKey}("correct");
process.exit(0);
} catch (error) {
finishRuntimeTrace_${programKey}(error?.clrsInputCancelled === true ? "cancelled" : "error");
printError_${programKey}(error);
process.exit(70);
}

function printError_${programKey}(error) {
    if (error?.clrsInputCancelled === true) {
        console.error("■ Ejecución cancelada durante la entrada.");
        return;
    }
    const message = runtimeErrorMessage_${programKey}(error);
    const location = error?.location ?? runtimeLocation_${programKey};
    const locationMessage = runtimeLocationMessage_${programKey}(location);

    console.error(
        \`✕ Error de ejecución\\n\\n\` +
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

function runtimeErrorMessage_${programKey}(error) {
    switch (error?.code) {
        case "ENOENT":
            return "El archivo solicitado no existe.";
        case "EACCES":
        case "EPERM":
            return "No hay permisos suficientes para completar la operación.";
    }

    switch (error?.name) {
        case "CLRSUserError":
            return String(error.message);
        case "TypeError":
            return "El programa intentó realizar una operación con un valor incompatible.";
        case "ReferenceError": {
            const uninitialized = /^Cannot access '\\$clrs\\$[0-9a-z]+\\$[a-z]\\$([0-9a-f]+)' before initialization$/u
                .exec(String(error.message));

            if (uninitialized != null) {
                const name = uninitialized[1].match(/../gu)
                    .map(code => String.fromCodePoint(parseInt(code, 16)))
                    .join("");

                return \`La variable «\${name}» se usó antes de asignarle un valor.\`;
            }

            return "El programa intentó utilizar un identificador que no está disponible.";
        }
        case "RangeError":
            return "El programa utilizó un valor fuera del rango permitido.";
        case "SyntaxError":
            return "El programa contiene una operación que no pudo interpretarse.";
        case "URIError":
            return "El programa utilizó una dirección con formato inválido.";
        default:
            return "El programa terminó inesperadamente.";
    }
}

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
