import {
    ENTRY_FUNCTION_NAME,
    getStandardLibraryHelp
} from "../../../src/api/shared/standard-library.js";

/**
 * Ayuda del formulario de llamadas: las funciones que el documento puede
 * llamar, propias o de sus archivos incluidos. Orienta, pero no impide
 * escribir una llamada a una función que todavía no existe.
 *
 * `functions` es el catálogo del host, o null si no se conoce (por ejemplo,
 * en el diagrama de un fragmento).
 */

/** Opciones del identificador: primero las del documento. */
export function getCallSuggestions(functions) {
    const seen = new Set();

    return Object.freeze(
        [...(functions ?? [])]
            .sort((left, right) =>
                Number(left.file != null) - Number(right.file != null) ||
                left.name.localeCompare(right.name, "es"))
            .filter(item => !seen.has(item.name) && seen.add(item.name))
            .map(item => Object.freeze({
                name: item.name,
                label: describeFunction(item)
            }))
    );
}

/**
 * @returns {{ kind: "info"|"warning", message: string }|null}
 */
export function describeCall(functions, identifier, argumentsText) {
    const name = String(identifier ?? "").trim();

    if (functions == null || !/^[A-Za-z_][A-Za-z0-9_]*$/u.test(name)) {
        return null;
    }

    const known = functions.find(item => item.name === name);

    if (known != null) {
        const expected = known.parameters.length;
        const received = countArguments(argumentsText);

        return expected === received
            ? hint("info", describeFunction(known))
            : hint(
                "warning",
                (expected === 0
                    ? `«${name}» no recibe argumentos`
                    : `«${name}» espera ${expected} ${expected === 1 ? "argumento" : "argumentos"}: ${known.parameters.join(", ")}`) +
                `. Se ${received === 1 ? "escribió" : "escribieron"} ${received}.`
            );
    }

    if (name === ENTRY_FUNCTION_NAME) {
        return null;
    }

    const library = getStandardLibraryHelp(name);

    return library == null
        ? hint("warning", `No hay una función «${name}» en este documento ni en sus archivos incluidos.`)
        : hint("info", library.signature);
}

/** Argumentos separados por comas, sin contar las de cadenas ni las anidadas. */
export function countArguments(text) {
    const source = String(text ?? "");
    let depth = 0;
    let count = 1;

    if (source.trim() === "") {
        return 0;
    }

    for (let index = 0; index < source.length; index += 1) {
        const character = source[index];

        if (character === "\"") {
            index += 1;
            while (index < source.length && source[index] !== "\"") {
                index += source[index] === "\\" ? 2 : 1;
            }
        } else if (character === "(" || character === "[") {
            depth += 1;
        } else if (character === ")" || character === "]") {
            depth -= 1;
        } else if (character === "," && depth === 0) {
            count += 1;
        }
    }

    return count;
}

function describeFunction({ name, parameters, file }) {
    const signature = `${name}(${parameters.join(", ")})`;

    return file == null ? signature : `${signature} — ${file}`;
}

function hint(kind, message) {
    return Object.freeze({ kind, message });
}
