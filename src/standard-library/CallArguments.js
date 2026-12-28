/**
 * Una función, con lo que hace falta para llamarla.
 *
 * @typedef {{ name: string, parameters: readonly string[], minimum?: number }} Callable
 * `minimum`: cuántos argumentos necesita, si los últimos se pueden omitir.
 */

/** Un parámetro como se declara: `n`, o `datos[]` si recibe un arreglo. */
export const describeParameter = ({ identifier, dimensions }) => identifier.name + "[]".repeat(dimensions?.length ?? 0);

/** `Sumar(a, b)` */
export const describeCallable = ({ name, parameters }) => `${name}(${parameters.join(", ")})`;

export const acceptsArguments = ({ parameters, minimum = parameters.length }, received) =>
    received >= minimum && received <= parameters.length;

/**
 * Por qué no se puede llamar a una función con esa cantidad de argumentos, o null: a cada parámetro le toca
 * uno, y no puede sobrar ninguno. Lo dicen igual el editor, el diagrama y las condiciones del depurador; el
 * programa, sin los nombres de los parámetros, que ya no conoce: ver `createValueRules`.
 *
 * @param {Callable} callable
 * @param {number} received
 * @param {string} [place] dónde están los argumentos, si no es en la llamada
 * @returns {string|null}
 */
export function explainArguments(callable, received, place = "aquí") {
    if (acceptsArguments(callable, received)) { return null; }

    const { parameters, minimum = parameters.length } = callable;
    const accepted = parameters.length === 0 ? "no recibe argumentos"
        : `recibe ${minimum === parameters.length ? "" : `${minimum} o `}${parameters.length} argumento${parameters.length === 1 ? "" : "s"}`;
    const message = `«${describeCallable(callable)}» ${accepted}, y ${place} ${received === 0 ? "no hay ninguno" : `hay ${received}`}.`;
    const extra = received - parameters.length;
    const missing = parameters.slice(received, minimum).map(name => `«${name.replaceAll("[]", "")}»`);

    return message + (
        missing.length > 1 ? ` Faltan ${missing.slice(0, -1).join(", ")} y ${missing.at(-1)}.`
            : missing.length === 1 ? ` Falta ${missing[0]}.`
                // Si no recibe ninguno, ya está dicho.
                : parameters.length === 0 ? ""
                    : extra === 1 ? " Sobra el último." : ` Sobran los ${extra} últimos.`
    );
}
