/**
 * Recuerda lo que devuelve una función pura para cada objeto que no cambia: una
 * expresión de costo, un término, un nodo del programa. El recuerdo dura lo que
 * el objeto.
 *
 * @template {object} Value
 * @template Result
 * @param {(value: Value) => Result} compute Sin efectos; sólo depende del objeto.
 * @returns {(value: Value) => Result}
 */
export function memoizeByIdentity(compute) {
    const results = new WeakMap();

    return value => {
        if (value == null) {
            return compute(value);
        }

        const known = results.get(value);

        if (known !== undefined) {
            return known;
        }

        const result = compute(value);

        results.set(value, result);

        return result;
    };
}
