import {
    CLRS_STANDARD_LIBRARY_CONTRACT_NAMES,
    ENTRY_FUNCTION_NAME,
    getStandardLibraryHelp,
    libraryModuleOf
} from "../../../src/api/shared/standard-library.js";

/**
 * Ayuda del formulario de llamadas: las funciones que el documento puede
 * llamar, sean propias, de sus archivos incluidos o de las bibliotecas que
 * ve. Orienta, pero no impide escribir una llamada a una función que todavía
 * no existe.
 *
 * El catálogo es null si no se conoce (por ejemplo, en el diagrama de un
 * fragmento).
 */

/**
 * Reúne las funciones que envió el host con las de las bibliotecas que ve el
 * documento. Una función del programa oculta la de biblioteca con su nombre.
 */
export function listCallableFunctions({ functions, libraries }) {
    if (functions == null) {
        return null;
    }

    const declared = new Set(functions.map(item => item.name));

    return Object.freeze([
        ...functions,
        ...CLRS_STANDARD_LIBRARY_CONTRACT_NAMES
            .filter(name =>
                libraries.includes(libraryModuleOf(name)) &&
                !declared.has(name))
            .map(name => Object.freeze({
                name,
                parameters: getStandardLibraryHelp(name).parameters,
                file: null,
                library: libraryModuleOf(name)
            }))
    ]);
}

/** Opciones del identificador: las propias, las incluidas y las de biblioteca. */
export function getCallSuggestions(functions) {
    const seen = new Set();

    return Object.freeze(
        [...(functions ?? [])]
            .sort((left, right) =>
                originRank(left) - originRank(right) ||
                left.name.localeCompare(right.name, "es"))
            .filter(item => !seen.has(item.name) && seen.add(item.name))
            .map(item => Object.freeze({
                name: item.name,
                label: describeFunction(item)
            }))
    );
}

/**
 * @param {readonly object[]|null} functions
 * @param {string} identifier
 * @param {string} argumentsText
 * @param {(field: "identifier"|"arguments") => boolean} [isReviewed]
 *   Si ya se puede avisar de un campo: mientras se escribe, todavía no.
 * @returns {{ kind: "info"|"warning", message: string }|null}
 */
export function describeCall(functions, identifier, argumentsText, isReviewed = () => true) {
    const name = String(identifier ?? "").trim();

    if (functions == null || !/^[A-Za-z_][A-Za-z0-9_]*$/u.test(name)) {
        return null;
    }

    const received = countArguments(argumentsText);
    // Dos funciones declaradas dentro de otras pueden llamarse igual.
    const candidates = functions.filter(item => item.name === name);
    const known = candidates.find(({ parameters }) => parameters.length === received) ?? candidates[0];

    if (known != null) {
        const expected = known.parameters.length;

        return expected === received || !isReviewed("arguments")
            ? hint("info", describeFunction(known))
            : hint(
                "warning",
                (expected === 0
                    ? `«${name}» no recibe argumentos`
                    : `«${name}» espera ${expected} ${expected === 1 ? "argumento" : "argumentos"}: ${known.parameters.join(", ")}`) +
                `. Se ${received === 1 ? "escribió" : "escribieron"} ${received}.`
            );
    }

    if (name === ENTRY_FUNCTION_NAME || !isReviewed("identifier")) {
        return null;
    }

    const library = libraryModuleOf(name);

    return library == null
        ? hint("warning", `No hay una función «${name}» en este documento ni en lo que incluye.`)
        : hint("warning", `«${name}» es de «${library}», que este documento no incluye. Agrégala en el panel Inclusiones.`);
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

function originRank({ file, library }) {
    return library != null ? 2 : file != null ? 1 : 0;
}

function describeFunction({ name, parameters, file, library }) {
    const signature = `${name}(${parameters.join(", ")})`;
    const origin = library ?? file;

    return origin == null ? signature : `${signature} — ${origin}`;
}

function hint(kind, message) {
    return Object.freeze({ kind, message });
}
