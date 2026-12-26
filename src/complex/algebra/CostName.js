/**
 * Nombre de la función de costo de una función del programa: el costo de `MEZCLA`
 * es `TMEZCLA`.
 *
 * Una llamada con un nombre así es un costo, y con otro, un valor. No se
 * confunden porque el motor nunca ve una función del programa cuyo nombre empiece
 * por `T`: la recibe marcada (ver `FunctionNameIsolation.js`).
 */
const COST_PREFIX = "T";

export function costNameOf(functionName) {
    return COST_PREFIX + functionName;
}

export function isCostName(name) {
    return name.startsWith(COST_PREFIX);
}

/** Función a la que pertenece un costo; otro nombre queda igual. */
export function functionOfCost(name) {
    return isCostName(name) ? name.slice(COST_PREFIX.length) : name;
}
