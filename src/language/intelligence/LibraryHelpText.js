import { libraryModuleOf } from "../../standard-library/LibraryNames.js";
import { StandardLibraryCost, StandardLibraryReturnType } from "../../standard-library/StandardLibraryCatalog.js";

const RETURN_TYPES = new Map([
    [StandardLibraryReturnType.VOID, "sin valor"],
    [StandardLibraryReturnType.NEVER, "no retorna"],
    [StandardLibraryReturnType.NUMBER, "Número"],
    [StandardLibraryReturnType.STRING, "Cadena"],
    [StandardLibraryReturnType.BOOLEAN, "Lógico"],
    [StandardLibraryReturnType.ARRAY, "Arreglo"]
]);
const COSTS = new Map([
    [StandardLibraryCost.LINEAR_M, "O(m)"],
    [StandardLibraryCost.LINEAR_K, "O(k)"],
    [StandardLibraryCost.LINEAR_N, "O(n)"],
    [StandardLibraryCost.TWO_N, "O(n)"],
    [StandardLibraryCost.N_LOG_N, "O(n log n)"]
]);

/** Lo que devuelve una función de biblioteca. */
export function describeReturnType(help) {
    return help.returnLabel ?? RETURN_TYPES.get(help.returnType) ?? "desconocido";
}

/** Qué hace una función de biblioteca, qué devuelve y cuánto cuesta. */
export function describeLibraryFunction(help) {
    const description = `${help.documentation}\n\nDevuelve: **${describeReturnType(help)}**.`;

    if (help.capability === "gui") {
        return `${description}\n\nCosto directo (modelo GUI): **${help.cost.formula}**. ${help.cost.detail}` +
            " No incluye espera humana, renderizado nativo ni el cuerpo de callbacks.";
    }

    // Las funciones de prueba no declaran costo: no son parte del algoritmo.
    return help.cost == null
        ? description
        : `${description} Costo declarado: **${COSTS.get(help.cost) ?? "O(1)"}**.`;
}

/** Lo mismo, con la biblioteca a la que pertenece y si el archivo la incluye. */
export function describeLibraryOrigin(help, isIncluded) {
    return `${describeLibraryFunction(help)}\n\n${describeLibrary(help.name, isIncluded)}`;
}

export function describeLibrary(name, isIncluded) {
    return `Biblioteca: \`${libraryModuleOf(name)}\`${isIncluded ? "." : ", que este archivo no incluye."}`;
}
